import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { revalidateModelTags } from "@/lib/cache/tags";
import type { DbClient } from "@/lib/db";
import {
  auditLog,
  changelog,
  companies,
  models,
  prices,
  publishSnapshots,
  stagingChanges,
} from "@/lib/db/schema";
import { stripControlChars } from "@/lib/security/sanitize";

export const StagingPricePayloadSchema = z
  .object({
    modelId: z.number().int().positive(),
    inputPerMtok: z.number().nonnegative().nullable(),
    outputPerMtok: z.number().nonnegative().nullable(),
    cachedInputPerMtok: z.number().nonnegative().nullable().optional(),
    summary: z.string().min(1).max(300).optional(),
  })
  .strict();

export async function approveStagingChange(
  db: DbClient,
  params: { stagingChangeId: number; actorGithubId: string; skipRevalidate?: boolean },
) {
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(stagingChanges)
      .where(
        and(eq(stagingChanges.id, params.stagingChangeId), eq(stagingChanges.state, "pending")),
      )
      .limit(1);

    if (!item) {
      throw new Error(`Pending staging change ${params.stagingChangeId} not found.`);
    }

    const payload = StagingPricePayloadSchema.parse(item.payload);
    const modelId = item.entityId ?? payload.modelId;

    const [modelRow] = await tx
      .select({
        id: models.id,
        slug: models.slug,
        name: models.name,
        companyId: models.companyId,
      })
      .from(models)
      .where(eq(models.id, modelId))
      .limit(1);

    if (!modelRow) {
      throw new Error(`Model ${modelId} not found.`);
    }

    const [companyRow] = await tx
      .select({ slug: companies.slug })
      .from(companies)
      .where(eq(companies.id, modelRow.companyId))
      .limit(1);

    const [activePrice] = await tx
      .select()
      .from(prices)
      .where(and(eq(prices.modelId, modelId), isNull(prices.effectiveTo)))
      .limit(1);

    if (activePrice) {
      await tx.update(prices).set({ effectiveTo: now }).where(eq(prices.id, activePrice.id));
    }

    const [insertedPrice] = await tx
      .insert(prices)
      .values({
        modelId,
        inputPerMtok: payload.inputPerMtok !== null ? payload.inputPerMtok.toString() : null,
        outputPerMtok: payload.outputPerMtok !== null ? payload.outputPerMtok.toString() : null,
        cachedInputPerMtok:
          payload.cachedInputPerMtok !== undefined && payload.cachedInputPerMtok !== null
            ? payload.cachedInputPerMtok.toString()
            : null,
        sourceId: item.sourceId,
        effectiveFrom: now,
        effectiveTo: null,
      })
      .returning({ id: prices.id });

    if (!insertedPrice) {
      throw new Error("Failed to insert new price row.");
    }

    const summary = stripControlChars(
      payload.summary ??
        `Updated ${modelRow.name} pricing to $${payload.inputPerMtok ?? "—"} / $${payload.outputPerMtok ?? "—"} per 1M tokens`,
    );

    const [insertedChangelog] = await tx
      .insert(changelog)
      .values({
        modelId,
        kind: "price",
        summary,
        happenedAt: now,
      })
      .returning({ id: changelog.id });

    const [snapshot] = await tx
      .insert(publishSnapshots)
      .values({
        stagingChangeId: item.id,
        modelId,
        previousPriceId: activePrice?.id ?? null,
        previousEffectiveTo: activePrice?.effectiveTo ?? null,
        newPriceId: insertedPrice.id,
        changelogId: insertedChangelog?.id ?? null,
        snapshotData: {
          previousInputPerMtok: activePrice?.inputPerMtok ?? null,
          previousOutputPerMtok: activePrice?.outputPerMtok ?? null,
          newInputPerMtok: payload.inputPerMtok,
          newOutputPerMtok: payload.outputPerMtok,
        },
        createdBy: params.actorGithubId,
      })
      .returning({ id: publishSnapshots.id });

    await tx
      .update(stagingChanges)
      .set({ state: "approved" })
      .where(eq(stagingChanges.id, item.id));

    await tx.insert(auditLog).values({
      actorGithubId: params.actorGithubId,
      action: "approve",
      targetType: "staging_change",
      targetId: String(item.id),
      details: {
        modelId,
        snapshotId: snapshot?.id ?? null,
        newPriceId: insertedPrice.id,
      },
    });

    return {
      snapshotId: snapshot?.id ?? null,
      newPriceId: insertedPrice.id,
      changelogId: insertedChangelog?.id ?? null,
      companySlug: companyRow?.slug ?? "openai",
      modelSlug: modelRow.slug,
    };
  });

  if (!params.skipRevalidate) {
    revalidateModelTags(result.companySlug, result.modelSlug);
  }

  return result;
}

export async function rejectStagingChange(
  db: DbClient,
  params: { stagingChangeId: number; actorGithubId: string; reason?: string },
) {
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(stagingChanges)
      .where(
        and(eq(stagingChanges.id, params.stagingChangeId), eq(stagingChanges.state, "pending")),
      )
      .limit(1);

    if (!item) {
      throw new Error(`Pending staging change ${params.stagingChangeId} not found.`);
    }

    await tx
      .update(stagingChanges)
      .set({ state: "rejected" })
      .where(eq(stagingChanges.id, item.id));

    await tx.insert(auditLog).values({
      actorGithubId: params.actorGithubId,
      action: "reject",
      targetType: "staging_change",
      targetId: String(item.id),
      details: {
        reason: params.reason ? stripControlChars(params.reason).slice(0, 240) : null,
      },
    });

    return { stagingChangeId: item.id, state: "rejected" as const };
  });
}

export async function rollbackPublishSnapshot(
  db: DbClient,
  params: { snapshotId: number; actorGithubId: string; skipRevalidate?: boolean },
) {
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const [snap] = await tx
      .select()
      .from(publishSnapshots)
      .where(and(eq(publishSnapshots.id, params.snapshotId), isNull(publishSnapshots.rolledBackAt)))
      .limit(1);

    if (!snap) {
      throw new Error(`Active publish snapshot ${params.snapshotId} not found.`);
    }

    if (snap.newPriceId !== null) {
      await tx.update(prices).set({ effectiveTo: now }).where(eq(prices.id, snap.newPriceId));
    }

    if (snap.previousPriceId !== null) {
      await tx
        .update(prices)
        .set({ effectiveTo: snap.previousEffectiveTo ?? null })
        .where(eq(prices.id, snap.previousPriceId));
    }

    if (snap.changelogId !== null) {
      await tx.delete(changelog).where(eq(changelog.id, snap.changelogId));
    }

    await tx
      .update(publishSnapshots)
      .set({ rolledBackAt: now, rolledBackBy: params.actorGithubId })
      .where(eq(publishSnapshots.id, snap.id));

    const [modelRow] = await tx
      .select({ slug: models.slug, companyId: models.companyId })
      .from(models)
      .where(eq(models.id, snap.modelId))
      .limit(1);

    const [companyRow] = modelRow
      ? await tx
          .select({ slug: companies.slug })
          .from(companies)
          .where(eq(companies.id, modelRow.companyId))
          .limit(1)
      : [];

    await tx.insert(auditLog).values({
      actorGithubId: params.actorGithubId,
      action: "rollback",
      targetType: "publish_snapshot",
      targetId: String(snap.id),
      details: {
        modelId: snap.modelId,
        previousPriceId: snap.previousPriceId,
        revertedPriceId: snap.newPriceId,
      },
    });

    return {
      snapshotId: snap.id,
      modelSlug: modelRow?.slug,
      companySlug: companyRow?.slug ?? "openai",
    };
  });

  if (!params.skipRevalidate) {
    revalidateModelTags(result.companySlug, result.modelSlug);
  }

  return result;
}
