import { and, desc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { revalidateTag } from "next/cache";
import postgres from "postgres";
import { MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import * as schema from "@/lib/db/schema";
import {
  auditLog,
  benchmarks,
  changelog,
  companies,
  models,
  prices,
  scores,
  sources,
  stagingChanges,
} from "@/lib/db/schema";

export const ALLOWED_KINDS = ["chat", "reasoning", "safety", "image", "voice", "search"] as const;
export type StagingState = "pending" | "approved" | "rejected";

export class StagingReviewError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "StagingReviewError";
  }
}

function getWriteUrl(): string {
  const writeUrl = process.env.DATABASE_WRITE_URL?.trim();
  if (!writeUrl || writeUrl.includes("replace-with")) {
    throw new StagingReviewError(
      "DATABASE_WRITE_URL is not configured (never falls back to DATABASE_URL).",
      503,
    );
  }
  return writeUrl;
}

function getReadOrWriteUrl(): string {
  const url = (process.env.DATABASE_WRITE_URL ?? process.env.DATABASE_URL)?.trim();
  if (!url || url.includes("replace-with")) {
    throw new StagingReviewError("Database URL is not configured.", 503);
  }
  return url;
}

export async function listStagedChanges(stateFilter: StagingState | "all" = "pending") {
  const client = postgres(getReadOrWriteUrl(), { max: 1, connect_timeout: 10 });
  const db = drizzle(client, { schema });
  try {
    const rows =
      stateFilter === "all"
        ? await db.select().from(stagingChanges).orderBy(desc(stagingChanges.id)).limit(100)
        : await db
            .select()
            .from(stagingChanges)
            .where(eq(stagingChanges.state, stateFilter))
            .orderBy(desc(stagingChanges.id))
            .limit(100);

    const recentAudit = await db
      .select({
        id: auditLog.id,
        actorGithubId: auditLog.actorGithubId,
        action: auditLog.action,
        targetType: auditLog.targetType,
        targetId: auditLog.targetId,
        details: auditLog.details,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .orderBy(desc(auditLog.id))
      .limit(20);

    return { rows, recentAudit };
  } finally {
    await client.end();
  }
}

export async function approveStagedChange(params: {
  id: number;
  actorGithubId: string;
  kind?: string;
  tier?: string;
}) {
  const { id, actorGithubId, kind, tier } = params;
  if (kind && !(ALLOWED_KINDS as readonly string[]).includes(kind)) {
    throw new StagingReviewError(
      `Invalid kind "${kind}". Allowed: ${ALLOWED_KINDS.join(", ")}`,
      400,
    );
  }

  const client = postgres(getWriteUrl(), { max: 1, connect_timeout: 15 });
  const db = drizzle(client, { schema });
  const now = new Date();

  try {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(stagingChanges)
        .where(eq(stagingChanges.id, id))
        .limit(1);

      if (!row) {
        throw new StagingReviewError(`Staging change #${id} not found.`, 404);
      }
      if (row.state !== "pending") {
        throw new StagingReviewError(`Staging change #${id} is already ${row.state}.`, 409);
      }

      const payload = (row.payload ?? {}) as Record<string, unknown>;
      const slug = String(payload.slug ?? "");
      const name = String(payload.name ?? slug);
      const sourceUrl = String(payload.sourceUrl ?? "https://openrouter.ai/api/v1/models");
      const sourcePublisher = String(payload.sourcePublisher ?? "OpenRouter");
      const fetchedAt = payload.fetchedAt ? new Date(String(payload.fetchedAt)) : now;

      const existingSource = await tx
        .select({ id: sources.id })
        .from(sources)
        .where(and(eq(sources.url, sourceUrl), eq(sources.publisher, sourcePublisher)))
        .limit(1);

      let sourceId = existingSource[0]?.id;
      if (!sourceId) {
        const [insertedSource] = await tx
          .insert(sources)
          .values({
            url: sourceUrl,
            publisher: sourcePublisher,
            title: `${name} (${sourcePublisher})`,
            fetchedAt,
          })
          .returning({ id: sources.id });
        if (!insertedSource) throw new StagingReviewError("Failed to create source row.", 500);
        sourceId = insertedSource.id;
      }

      let targetModelId = row.entityId;

      if (row.entity === "model") {
        const companySlug = String(payload.companySlug ?? "");
        const [company] = await tx
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.slug, companySlug))
          .limit(1);
        if (!company) {
          throw new StagingReviewError(
            `Company "${companySlug}" not found for staged model "${slug}".`,
            400,
          );
        }

        const [existingModel] = await tx
          .select({ id: models.id })
          .from(models)
          .where(eq(models.slug, slug))
          .limit(1);

        if (existingModel) {
          targetModelId = existingModel.id;
        } else {
          const [insertedModel] = await tx
            .insert(models)
            .values({
              companyId: company.id,
              slug,
              name,
              family: kind ?? null,
              apiId: payload.apiId ? String(payload.apiId) : null,
              tier: tier ?? "Reviewed",
              modalitiesIn: Array.isArray(payload.modalitiesIn)
                ? (payload.modalitiesIn as string[])
                : ["text"],
              modalitiesOut: Array.isArray(payload.modalitiesOut)
                ? (payload.modalitiesOut as string[])
                : ["text"],
              contextTokens:
                typeof payload.contextTokens === "number" ? payload.contextTokens : null,
              maxOutputTokens:
                typeof payload.maxOutputTokens === "number" ? payload.maxOutputTokens : null,
              openWeights: Boolean(payload.openWeights),
              releasedAt: payload.releasedAt ? new Date(String(payload.releasedAt)) : null,
              status: "active",
            })
            .returning({ id: models.id });
          if (!insertedModel) throw new StagingReviewError("Failed to insert model.", 500);
          targetModelId = insertedModel.id;
        }

        await tx.insert(changelog).values({
          modelId: targetModelId,
          kind: "release",
          summary: `Approved ${name} (${sourcePublisher})`,
          happenedAt: now,
        });
      }

      if (
        targetModelId &&
        (row.entity === "model" || row.entity === "price") &&
        (payload.inputPerMtok != null || payload.outputPerMtok != null)
      ) {
        await tx
          .update(prices)
          .set({ effectiveTo: now })
          .where(and(eq(prices.modelId, targetModelId), isNull(prices.effectiveTo)));

        await tx.insert(prices).values({
          modelId: targetModelId,
          inputPerMtok: payload.inputPerMtok != null ? String(payload.inputPerMtok) : null,
          outputPerMtok: payload.outputPerMtok != null ? String(payload.outputPerMtok) : null,
          cachedInputPerMtok:
            payload.cachedInputPerMtok != null ? String(payload.cachedInputPerMtok) : null,
          isPreferred: true,
          effectiveFrom: now,
          effectiveTo: null,
          sourceId,
        });

        if (row.entity === "price") {
          await tx.insert(changelog).values({
            modelId: targetModelId,
            kind: "price",
            summary: `Updated pricing for ${name} (${sourcePublisher})`,
            happenedAt: now,
          });
        }
      }

      if (targetModelId && payload.aaScores && typeof payload.aaScores === "object") {
        const aa = payload.aaScores as Record<string, unknown>;
        const pairs: Array<[string, string, unknown]> = [
          ["aa-intelligence-index", "Artificial Analysis Intelligence Index", aa.intelligenceIndex],
          ["aa-coding-index", "Artificial Analysis Coding Index", aa.codingIndex],
          ["aa-agentic-index", "Artificial Analysis Agentic Index", aa.agenticIndex],
        ];
        for (const [bSlug, bName, val] of pairs) {
          if (typeof val !== "number") continue;
          let [bench] = await tx
            .select({ id: benchmarks.id })
            .from(benchmarks)
            .where(eq(benchmarks.slug, bSlug))
            .limit(1);
          if (!bench) {
            const [insertedBench] = await tx
              .insert(benchmarks)
              .values({
                slug: bSlug,
                name: bName,
                publisher: "Artificial Analysis",
                kind: "independent",
                url: "https://artificialanalysis.ai",
              })
              .returning({ id: benchmarks.id });
            bench = insertedBench;
          }
          if (bench) {
            await tx.insert(scores).values({
              modelId: targetModelId,
              benchmarkId: bench.id,
              valueText: String(val),
              valueNum: String(val),
              unit: "index",
              isPreferred: true,
              measuredAt: aa.measuredAt ? new Date(String(aa.measuredAt)) : now,
              sourceId,
            });
          }
        }
      }

      await tx.update(stagingChanges).set({ state: "approved" }).where(eq(stagingChanges.id, id));

      await tx.insert(auditLog).values({
        actorGithubId,
        action: "approve",
        targetType: "staging_change",
        targetId: String(id),
        details: {
          entity: row.entity,
          slug,
          kind: kind ?? null,
          tier: tier ?? null,
          modelId: targetModelId,
        },
      });
    });

    revalidateTag(MODELS_PUBLIC_TAG, "max");
  } finally {
    await client.end();
  }
}

export async function rejectStagedChange(params: {
  id: number;
  actorGithubId: string;
  reason?: string;
}) {
  const { id, actorGithubId, reason } = params;
  const client = postgres(getWriteUrl(), { max: 1, connect_timeout: 15 });
  const db = drizzle(client, { schema });

  try {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(stagingChanges)
        .where(eq(stagingChanges.id, id))
        .limit(1);
      if (!row) {
        throw new StagingReviewError(`Staging change #${id} not found.`, 404);
      }
      if (row.state !== "pending") {
        throw new StagingReviewError(`Staging change #${id} is already ${row.state}.`, 409);
      }

      await tx.update(stagingChanges).set({ state: "rejected" }).where(eq(stagingChanges.id, id));

      await tx.insert(auditLog).values({
        actorGithubId,
        action: "reject",
        targetType: "staging_change",
        targetId: String(id),
        details: { entity: row.entity, reason: reason?.slice(0, 300) ?? null },
      });
    });
  } finally {
    await client.end();
  }
}
