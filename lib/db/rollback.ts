import { and, count, desc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { Pool } from "@neondatabase/serverless";
import { revalidateModelTags } from "@/lib/cache/tags";
import { createDbClient, createWriteDbClient } from "@/lib/db";
import { lockModelWrite } from "@/lib/db/locks";
import * as schema from "@/lib/db/schema";
import {
  auditLog,
  changelog,
  companies,
  models,
  prices,
  publishSnapshots,
  stagingChanges,
  syncRuns,
} from "@/lib/db/schema";
import { createStagingReviewPool, StagingReviewError } from "@/lib/db/staging-review";
import { logError, scrubObject } from "@/lib/logging";

export class RollbackError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "RollbackError";
  }
}

export interface SnapshotListItem {
  id: number;
  stagingChangeId: number | null;
  modelId: number;
  modelSlug: string;
  modelName: string;
  previousPriceId: number | null;
  newPriceId: number | null;
  snapshotData: Record<string, unknown>;
  createdBy: string;
  createdAt: string;
  rolledBackAt: string | null;
  rolledBackBy: string | null;
}

export interface SyncRunListItem {
  id: number;
  source: string;
  trigger: string;
  status: "running" | "succeeded" | "partial" | "failed";
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  autoPublishedModels: number;
  autoUpdatedPrices: number;
  autoFilledSpecs: number;
  stagedModels: number;
  stagedPrices: number;
  stagedScores: number;
  droppedRows: number;
  unmatchedCount: number;
  snapshotRef: string | null;
  warnings: string[];
  errorMessage: string | null;
}

export interface OperationsOverview {
  snapshots: SnapshotListItem[];
  syncRuns: SyncRunListItem[];
  lastSync: SyncRunListItem | null;
  pendingCount: number;
}

export interface SyncRunRecordInput {
  source: string;
  trigger: string;
  status: "succeeded" | "partial" | "failed";
  startedAt: Date;
  finishedAt: Date;
  autoPublishedModels?: number;
  autoUpdatedPrices?: number;
  autoFilledSpecs?: number;
  stagedModels?: number;
  stagedPrices?: number;
  stagedScores?: number;
  droppedRows?: number;
  unmatchedCount?: number;
  snapshotRef?: string | null;
  warnings?: string[];
  errorMessage?: string | null;
}

/**
 * Best-effort writer for the `sync_runs` ledger so sync outcomes (including failures)
 * are visible inside `/admin` without breaking the primary sync flow if logging fails.
 */
export async function recordSyncRun(input: SyncRunRecordInput): Promise<void> {
  try {
    const { db, client } = createWriteDbClient();
    try {
      const durationMs = Math.max(0, input.finishedAt.getTime() - input.startedAt.getTime());
      const scrubbedWarnings = (input.warnings ?? [])
        .slice(0, 20)
        .map((w) => String(scrubObject(w)));
      const scrubbedError = input.errorMessage
        ? String(scrubObject(input.errorMessage)).slice(0, 500)
        : null;
      await db.insert(syncRuns).values({
        source: input.source.slice(0, 64),
        trigger: input.trigger.slice(0, 64),
        status: input.status,
        startedAt: input.startedAt,
        finishedAt: input.finishedAt,
        durationMs,
        autoPublishedModels: input.autoPublishedModels ?? 0,
        autoUpdatedPrices: input.autoUpdatedPrices ?? 0,
        autoFilledSpecs: input.autoFilledSpecs ?? 0,
        stagedModels: input.stagedModels ?? 0,
        stagedPrices: input.stagedPrices ?? 0,
        stagedScores: input.stagedScores ?? 0,
        droppedRows: input.droppedRows ?? 0,
        unmatchedCount: input.unmatchedCount ?? 0,
        snapshotRef: input.snapshotRef ? input.snapshotRef.slice(0, 120) : null,
        warnings: scrubbedWarnings,
        errorMessage: scrubbedError,
      });
    } finally {
      await client.end();
    }
  } catch (err) {
    logError("sync_run_ledger_write_failed", {
      source: input.source,
      message: err instanceof Error ? err.message : "unknown",
    });
  }
}

export async function listOperationsOverview(): Promise<OperationsOverview> {
  const { db, client } = createDbClient();
  try {
    const [snapshotRows, syncRunRows, pendingCountRows] = await Promise.all([
      db
        .select({
          id: publishSnapshots.id,
          stagingChangeId: publishSnapshots.stagingChangeId,
          modelId: publishSnapshots.modelId,
          modelSlug: models.slug,
          modelName: models.name,
          previousPriceId: publishSnapshots.previousPriceId,
          newPriceId: publishSnapshots.newPriceId,
          snapshotData: publishSnapshots.snapshotData,
          createdBy: publishSnapshots.createdBy,
          createdAt: publishSnapshots.createdAt,
          rolledBackAt: publishSnapshots.rolledBackAt,
          rolledBackBy: publishSnapshots.rolledBackBy,
        })
        .from(publishSnapshots)
        .innerJoin(models, eq(publishSnapshots.modelId, models.id))
        .orderBy(desc(publishSnapshots.createdAt), desc(publishSnapshots.id))
        .limit(40),
      db.select().from(syncRuns).orderBy(desc(syncRuns.startedAt), desc(syncRuns.id)).limit(30),
      db.select({ total: count() }).from(stagingChanges).where(eq(stagingChanges.state, "pending")),
    ]);

    const mappedSyncRuns: SyncRunListItem[] = syncRunRows.map((r) => ({
      id: r.id,
      source: r.source,
      trigger: r.trigger,
      status: r.status,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
      durationMs: r.durationMs,
      autoPublishedModels: r.autoPublishedModels,
      autoUpdatedPrices: r.autoUpdatedPrices,
      autoFilledSpecs: r.autoFilledSpecs,
      stagedModels: r.stagedModels,
      stagedPrices: r.stagedPrices,
      stagedScores: r.stagedScores,
      droppedRows: r.droppedRows,
      unmatchedCount: r.unmatchedCount,
      snapshotRef: r.snapshotRef,
      warnings: Array.isArray(r.warnings) ? r.warnings : [],
      errorMessage: r.errorMessage,
    }));

    return {
      snapshots: snapshotRows.map((r) => ({
        id: r.id,
        stagingChangeId: r.stagingChangeId,
        modelId: r.modelId,
        modelSlug: r.modelSlug,
        modelName: r.modelName,
        previousPriceId: r.previousPriceId,
        newPriceId: r.newPriceId,
        snapshotData: r.snapshotData ?? {},
        createdBy: r.createdBy,
        createdAt: r.createdAt.toISOString(),
        rolledBackAt: r.rolledBackAt ? r.rolledBackAt.toISOString() : null,
        rolledBackBy: r.rolledBackBy,
      })),
      syncRuns: mappedSyncRuns,
      lastSync: mappedSyncRuns[0] ?? null,
      pendingCount: Number(pendingCountRows[0]?.total ?? 0),
    };
  } finally {
    await client.end();
  }
}

export async function rollbackPublishSnapshot(params: {
  snapshotId: number;
  actorGithubId: string;
  reason?: string;
  pool?: Pool;
  dbOverride?: ReturnType<typeof drizzle<typeof schema>>;
}): Promise<{ snapshotId: number; modelSlug: string; revalidated: boolean }> {
  const { snapshotId, actorGithubId, reason } = params;
  const now = new Date();

  let ownedPool: Pool | null = null;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  if (params.dbOverride) {
    db = params.dbOverride;
  } else {
    try {
      ownedPool = params.pool ? null : createStagingReviewPool();
      const pool = params.pool ?? ownedPool!;
      db = drizzle(pool, { schema });
    } catch (err) {
      if (err instanceof StagingReviewError) {
        throw new RollbackError(err.message, err.statusCode);
      }
      throw new RollbackError("Database service unavailable.", 503);
    }
  }

  let modelSlug = "";
  let companySlug = "";

  try {
    await db.transaction(async (tx) => {
      // 1. Atomic claim prevents concurrent double-rollbacks
      const [claimed] = await tx
        .update(publishSnapshots)
        .set({ rolledBackAt: now, rolledBackBy: actorGithubId })
        .where(and(eq(publishSnapshots.id, snapshotId), isNull(publishSnapshots.rolledBackAt)))
        .returning();

      if (!claimed) {
        const [existing] = await tx
          .select({
            id: publishSnapshots.id,
            rolledBackAt: publishSnapshots.rolledBackAt,
          })
          .from(publishSnapshots)
          .where(eq(publishSnapshots.id, snapshotId))
          .limit(1);
        if (!existing) {
          throw new RollbackError(`Snapshot #${snapshotId} not found.`, 404);
        }
        throw new RollbackError(`Snapshot #${snapshotId} was already rolled back.`, 409);
      }

      if (!claimed.newPriceId) {
        throw new RollbackError(
          `Snapshot #${snapshotId} has no price change attached to roll back.`,
          409,
        );
      }

      await lockModelWrite(tx, claimed.modelId);

      // 2. Confirm newPriceId is still the active price (not superseded by a later change)
      const [activePrice] = await tx
        .select({ id: prices.id })
        .from(prices)
        .where(and(eq(prices.modelId, claimed.modelId), isNull(prices.effectiveTo)))
        .limit(1);

      if (!activePrice || activePrice.id !== claimed.newPriceId) {
        throw new RollbackError(
          `Snapshot #${snapshotId} was superseded by a newer price change and cannot be rolled back automatically.`,
          409,
        );
      }

      // 3. Close newPriceId FIRST so partial unique index prices_active_model_unique_idx is respected
      await tx.update(prices).set({ effectiveTo: now }).where(eq(prices.id, claimed.newPriceId));

      // 4. Restore previousPriceId if present, verifying ownership & that a row exists
      if (claimed.previousPriceId) {
        const updateRes = tx
          .update(prices)
          .set({ effectiveTo: claimed.previousEffectiveTo ?? null })
          .where(and(eq(prices.id, claimed.previousPriceId), eq(prices.modelId, claimed.modelId)));
        if (typeof (updateRes as { returning?: unknown }).returning === "function") {
          const restored = await (
            updateRes as {
              returning: (cols: { id: typeof prices.id }) => Promise<Array<{ id: number }>>;
            }
          ).returning({ id: prices.id });
          if (restored.length === 0) {
            throw new RollbackError(
              `Snapshot #${snapshotId} references missing or mismatched previous price #${claimed.previousPriceId}; rollback aborted.`,
              409,
            );
          }
        } else {
          await updateRes;
        }
      }

      const [modelInfo] = await tx
        .select({
          slug: models.slug,
          name: models.name,
          companySlug: companies.slug,
        })
        .from(models)
        .innerJoin(companies, eq(models.companyId, companies.id))
        .where(eq(models.id, claimed.modelId))
        .limit(1);

      modelSlug = modelInfo?.slug ?? String(claimed.modelId);
      companySlug = modelInfo?.companySlug ?? "openai";
      const modelName = modelInfo?.name ?? modelSlug;

      const reasonSuffix = reason?.trim() ? ` — ${reason.trim()}` : "";
      await tx.insert(changelog).values({
        modelId: claimed.modelId,
        kind: "price",
        summary: `Rolled back pricing change for ${modelName} (snapshot #${snapshotId})${reasonSuffix}`,
        happenedAt: now,
      });

      await tx.insert(auditLog).values({
        actorGithubId,
        action: "rollback_snapshot",
        targetType: "publish_snapshot",
        targetId: String(snapshotId),
        details: {
          modelId: claimed.modelId,
          modelSlug,
          closedPriceId: claimed.newPriceId,
          restoredPriceId: claimed.previousPriceId,
          reason: reason?.trim() || null,
        },
      });
    });
  } finally {
    if (ownedPool) {
      await ownedPool.end();
    }
  }

  let revalidated = false;
  try {
    revalidateModelTags(companySlug, modelSlug);
    revalidated = true;
  } catch {
    // No incremental cache in CLI / unit-test environments
  }

  return { snapshotId, modelSlug, revalidated };
}
