import { neon, Pool } from "@neondatabase/serverless";
import { and, desc, eq, isNull } from "drizzle-orm";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { drizzle } from "drizzle-orm/neon-serverless";
import { revalidateTag } from "next/cache";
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

export interface LiveModelSnapshot {
  id: number;
  slug: string;
  name: string;
  status: string;
  contextTokens: number | null;
  maxOutputTokens: number | null;
  inputPerMtok: string | null;
  outputPerMtok: string | null;
}

export interface AdminAnalytics {
  today: {
    came: number;
    approved: number;
    rejected: number;
    pendingTotal: number;
  };
  byEntity: {
    model: number;
    price: number;
    score: number;
  };
  dailySeries: Array<{
    date: string;
    label: string;
    staged: number;
    approved: number;
    rejected: number;
  }>;
}

function toDayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export async function listStagedChanges(stateFilter: StagingState | "all" = "pending") {
  const db = drizzleHttp(neon(getReadOrWriteUrl()), { schema });
  const [rows, recentAudit, allStagedMeta, recentAuditMeta, liveModels, activePrices] =
    await Promise.all([
      stateFilter === "all"
        ? db.select().from(stagingChanges).orderBy(desc(stagingChanges.id)).limit(100)
        : db
            .select()
            .from(stagingChanges)
            .where(eq(stagingChanges.state, stateFilter))
            .orderBy(desc(stagingChanges.id))
            .limit(100),
      db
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
        .limit(20),
      db
        .select({
          entity: stagingChanges.entity,
          state: stagingChanges.state,
          createdAt: stagingChanges.createdAt,
        })
        .from(stagingChanges)
        .limit(1000),
      db
        .select({
          action: auditLog.action,
          createdAt: auditLog.createdAt,
        })
        .from(auditLog)
        .orderBy(desc(auditLog.id))
        .limit(1000),
      db
        .select({
          id: models.id,
          slug: models.slug,
          name: models.name,
          status: models.status,
          contextTokens: models.contextTokens,
          maxOutputTokens: models.maxOutputTokens,
        })
        .from(models),
      db
        .select({
          modelId: prices.modelId,
          inputPerMtok: prices.inputPerMtok,
          outputPerMtok: prices.outputPerMtok,
        })
        .from(prices)
        .where(isNull(prices.effectiveTo)),
    ]);

  const priceByModelId = new Map(activePrices.map((p) => [p.modelId, p]));
  const liveBySlug = new Map<string, LiveModelSnapshot>();
  const liveById = new Map<number, LiveModelSnapshot>();
  for (const m of liveModels) {
    const p = priceByModelId.get(m.id);
    const snap: LiveModelSnapshot = {
      id: m.id,
      slug: m.slug,
      name: m.name,
      status: m.status ?? "active",
      contextTokens: m.contextTokens,
      maxOutputTokens: m.maxOutputTokens,
      inputPerMtok: p?.inputPerMtok ?? null,
      outputPerMtok: p?.outputPerMtok ?? null,
    };
    liveBySlug.set(m.slug, snap);
    liveById.set(m.id, snap);
  }

  const enrichedRows = rows.map((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const slug = typeof payload.slug === "string" ? payload.slug : "";
    const live =
      (row.entityId ? liveById.get(row.entityId) : undefined) ??
      (slug ? liveBySlug.get(slug) : undefined) ??
      null;

    const samePrice =
      row.entity === "price" &&
      live !== null &&
      Number(live.inputPerMtok ?? -1) === Number(payload.inputPerMtok ?? -1) &&
      Number(live.outputPerMtok ?? -1) === Number(payload.outputPerMtok ?? -1);

    return { ...row, live, isNoChange: samePrice };
  });

  const now = new Date();
  const todayKey = toDayKey(now);
  const days: Array<{ date: string; label: string; staged: number; approved: number; rejected: number }> = [];
  const dayMap = new Map<string, (typeof days)[number]>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - i);
    const key = toDayKey(d);
    const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const entry = { date: key, label, staged: 0, approved: 0, rejected: 0 };
    days.push(entry);
    dayMap.set(key, entry);
  }

  let cameToday = 0;
  let pendingTotal = 0;
  const byEntity = { model: 0, price: 0, score: 0 };

  for (const s of allStagedMeta) {
    const key = toDayKey(new Date(s.createdAt));
    if (key === todayKey) cameToday += 1;
    const bucket = dayMap.get(key);
    if (bucket) bucket.staged += 1;
    if (s.state === "pending") {
      pendingTotal += 1;
      if (s.entity === "model" || s.entity === "price" || s.entity === "score") {
        byEntity[s.entity] += 1;
      }
    }
  }

  let approvedToday = 0;
  let rejectedToday = 0;
  for (const a of recentAuditMeta) {
    const key = toDayKey(new Date(a.createdAt));
    const bucket = dayMap.get(key);
    if (a.action === "approve") {
      if (key === todayKey) approvedToday += 1;
      if (bucket) bucket.approved += 1;
    } else if (a.action === "reject") {
      if (key === todayKey) rejectedToday += 1;
      if (bucket) bucket.rejected += 1;
    }
  }

  const analytics: AdminAnalytics = {
    today: {
      came: cameToday,
      approved: approvedToday,
      rejected: rejectedToday,
      pendingTotal,
    },
    byEntity,
    dailySeries: days,
  };

  return { rows: enrichedRows, recentAudit, analytics };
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

  const pool = new Pool({ connectionString: getWriteUrl() });
  const db = drizzle(pool, { schema });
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
        const [prevActivePrice] = await tx
          .select({
            inputPerMtok: prices.inputPerMtok,
            outputPerMtok: prices.outputPerMtok,
          })
          .from(prices)
          .where(and(eq(prices.modelId, targetModelId), isNull(prices.effectiveTo)))
          .limit(1);

        await tx
          .update(prices)
          .set({ effectiveTo: now })
          .where(and(eq(prices.modelId, targetModelId), isNull(prices.effectiveTo)));

        const nextIn = payload.inputPerMtok != null ? Number(payload.inputPerMtok) : null;
        const nextOut = payload.outputPerMtok != null ? Number(payload.outputPerMtok) : null;

        await tx.insert(prices).values({
          modelId: targetModelId,
          inputPerMtok: payload.inputPerMtok != null ? String(payload.inputPerMtok) : null,
          outputPerMtok: payload.outputPerMtok != null ? String(payload.outputPerMtok) : null,
          cachedInputPerMtok:
            payload.cachedInputPerMtok != null ? String(payload.cachedInputPerMtok) : null,
          notes: "verified: admin-approved",
          isPreferred: true,
          effectiveFrom: now,
          effectiveTo: null,
          sourceId,
        });

        if (row.entity === "price") {
          const prevIn = prevActivePrice?.inputPerMtok != null ? Number(prevActivePrice.inputPerMtok) : null;
          const prevOut = prevActivePrice?.outputPerMtok != null ? Number(prevActivePrice.outputPerMtok) : null;
          const deltaText =
            prevIn !== null && prevOut !== null && nextIn !== null && nextOut !== null
              ? `$${prevIn} / $${prevOut} → $${nextIn} / $${nextOut}`
              : null;
          await tx.insert(changelog).values({
            modelId: targetModelId,
            kind: "price",
            summary: deltaText
              ? `Updated pricing for ${name}: ${deltaText} (${sourcePublisher})`
              : `Updated pricing for ${name} (${sourcePublisher})`,
            happenedAt: now,
          });
        }
      }

      if (targetModelId && payload.aaScores && typeof payload.aaScores === "object") {
        const aa = payload.aaScores as Record<string, unknown>;
        const pairs: Array<[string, string, unknown, string]> = [
          ["aa-intelligence-index", "Artificial Analysis Intelligence Index", aa.intelligenceIndex, "index"],
          ["aa-coding-index", "Artificial Analysis Coding Index", aa.codingIndex, "index"],
          ["aa-agentic-index", "Artificial Analysis Agentic Index", aa.agenticIndex, "index"],
          ["aa-output-speed", "Artificial Analysis Output Speed", aa.outputTokensPerSec, "tok/s"],
          ["aa-ttft", "Artificial Analysis Time to First Token", aa.ttftSeconds, "s"],
        ];
        for (const [bSlug, bName, val, unit] of pairs) {
          if (typeof val !== "number" || !Number.isFinite(val)) continue;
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
            await tx
              .update(scores)
              .set({ isPreferred: false })
              .where(
                and(
                  eq(scores.modelId, targetModelId),
                  eq(scores.benchmarkId, bench.id),
                  eq(scores.isPreferred, true),
                ),
              );

            await tx.insert(scores).values({
              modelId: targetModelId,
              benchmarkId: bench.id,
              valueText: String(val),
              valueNum: String(val),
              unit,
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

    try {
      revalidateTag(MODELS_PUBLIC_TAG, "max");
    } catch {
      // No incremental cache in CLI or unit-test environment
    }
  } finally {
    await pool.end();
  }
}

export async function rejectStagedChange(params: {
  id: number;
  actorGithubId: string;
  reason?: string;
}) {
  const { id, actorGithubId, reason } = params;
  const pool = new Pool({ connectionString: getWriteUrl() });
  const db = drizzle(pool, { schema });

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
    await pool.end();
  }
}
