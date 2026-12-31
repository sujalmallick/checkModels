import { neon, type Pool } from "@neondatabase/serverless";
import { and, count, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { drizzle } from "drizzle-orm/neon-serverless";
import { revalidateTag } from "next/cache";
import { IMMEDIATE_REVALIDATE_PROFILE, MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { createNeonPool } from "@/lib/db";
import { lockModelSlugWrite, lockModelWrite } from "@/lib/db/locks";
import * as schema from "@/lib/db/schema";
import {
  auditLog,
  benchmarks,
  changelog,
  companies,
  models,
  prices,
  publishSnapshots,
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

function parseOptionalDate(raw: unknown, fallback: Date): Date {
  if (raw === null || raw === undefined || String(raw).trim() === "") return fallback;
  const parsed = new Date(String(raw));
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function validateHttpsUrl(raw: unknown, fieldName: string): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    throw new StagingReviewError(`Missing ${fieldName}.`, 400);
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new StagingReviewError(`Invalid ${fieldName} URL.`, 400);
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    throw new StagingReviewError(`${fieldName} must use https://.`, 400);
  }
  return parsed.toString();
}

const MAX_VALID_PRICE = 1_000_000;
const MAX_ABS_SCORE_VALUE = 100_000_000;

function parsePriceNullable(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function parseStrictPriceField(raw: unknown, fieldName: string): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n >= MAX_VALID_PRICE) {
    throw new StagingReviewError(
      `Invalid ${fieldName}: must be a finite number in [0, ${MAX_VALID_PRICE}).`,
      400,
    );
  }
  return n;
}

function samePriceValue(a: unknown, b: unknown): boolean {
  const na = parsePriceNullable(a);
  const nb = parsePriceNullable(b);
  if (na === null && nb === null) return true;
  if (na === null || nb === null) return false;
  return na === nb;
}

export function createStagingReviewPool(): Pool {
  return createNeonPool(getWriteUrl(), { max: 3 });
}

export function revalidatePublicModelsCache(): void {
  try {
    revalidateTag(MODELS_PUBLIC_TAG, IMMEDIATE_REVALIDATE_PROFILE);
  } catch {
    // No incremental cache in CLI or unit-test environment
  }
}

function getWriteUrl(): string {
  const writeUrl = process.env.DATABASE_WRITE_URL?.trim();
  if (!writeUrl || writeUrl.includes("replace-with")) {
    throw new StagingReviewError("Write database is not configured on this server.", 503);
  }
  return writeUrl;
}

function getReadOrWriteUrl(): string {
  const url = (process.env.DATABASE_URL ?? process.env.DATABASE_WRITE_URL)?.trim();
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

export interface SelectedDayAnalytics {
  date: string;
  label: string;
  staged: number;
  publishedTotal: number;
  autoPublishedModels: number;
  autoUpdatedPrices: number;
  manualApproved: number;
  rejected: number;
}

export interface AdminAnalytics {
  today: {
    came: number;
    approved: number;
    rejected: number;
    pendingTotal: number;
    publishedTotal: number;
    autoPublishedModels: number;
    autoUpdatedPrices: number;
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
    published: number;
    autoPublished: number;
    autoPublishedModels: number;
    autoUpdatedPrices: number;
  }>;
  selectedDay: SelectedDayAnalytics;
}

function toDayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function resolveSelectedUtcDate(selectedDate: string | undefined, fallbackKey: string): string {
  if (!selectedDate || !/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
    return fallbackKey;
  }
  const parsed = new Date(`${selectedDate}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || toDayKey(parsed) !== selectedDate) {
    return fallbackKey;
  }
  return selectedDate;
}

export async function listStagedChanges(
  stateFilter: StagingState | "all" = "pending",
  selectedDate?: string,
) {
  const db = drizzleHttp(neon(getReadOrWriteUrl()), { schema });
  const now = new Date();
  const todayKey = toDayKey(now);
  const effectiveSelectedDate = resolveSelectedUtcDate(selectedDate, todayKey);
  const selectedStart = new Date(`${effectiveSelectedDate}T00:00:00.000Z`);
  const selectedEnd = new Date(selectedStart);
  selectedEnd.setUTCDate(selectedEnd.getUTCDate() + 1);
  const selectedLabel = selectedStart.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

  const windowStart = new Date(now);
  windowStart.setUTCHours(0, 0, 0, 0);
  windowStart.setUTCDate(windowStart.getUTCDate() - 6);
  const windowEnd = new Date(now);
  windowEnd.setUTCHours(0, 0, 0, 0);
  windowEnd.setUTCDate(windowEnd.getUTCDate() + 1);

  const stagedDayExpr = sql<string>`to_char(${stagingChanges.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const auditDayExpr = sql<string>`to_char(${auditLog.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;

  const [
    rows,
    recentAudit,
    pendingByEntity,
    stagedByDay,
    auditByDay,
    selectedStagedRows,
    selectedAuditRows,
    liveModels,
    activePrices,
  ] = await Promise.all([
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
        pendingCount: count(),
      })
      .from(stagingChanges)
      .where(eq(stagingChanges.state, "pending"))
      .groupBy(stagingChanges.entity),
    db
      .select({
        day: stagedDayExpr,
        stagedCount: count(),
      })
      .from(stagingChanges)
      .where(
        and(gte(stagingChanges.createdAt, windowStart), lt(stagingChanges.createdAt, windowEnd)),
      )
      .groupBy(stagedDayExpr),
    db
      .select({
        day: auditDayExpr,
        approvedCount: sql<number>`cast(count(case when ${auditLog.action} = 'approve' then 1 end) as int)`,
        rejectedCount: sql<number>`cast(count(case when ${auditLog.action} = 'reject' then 1 end) as int)`,
        autoPublishedModelsCount: sql<number>`cast(count(case when ${auditLog.action} = 'auto_publish_model' then 1 end) as int)`,
        autoUpdatedPricesCount: sql<number>`cast(count(case when ${auditLog.action} = 'auto_approve_price' then 1 end) as int)`,
      })
      .from(auditLog)
      .where(and(gte(auditLog.createdAt, windowStart), lt(auditLog.createdAt, windowEnd)))
      .groupBy(auditDayExpr),
    db
      .select({
        selectedStagedCount: count(),
      })
      .from(stagingChanges)
      .where(
        and(
          gte(stagingChanges.createdAt, selectedStart),
          lt(stagingChanges.createdAt, selectedEnd),
        ),
      ),
    db
      .select({
        selectedManualApprovedCount: sql<number>`cast(count(case when ${auditLog.action} = 'approve' then 1 end) as int)`,
        selectedRejectedCount: sql<number>`cast(count(case when ${auditLog.action} = 'reject' then 1 end) as int)`,
        selectedAutoPublishedModelsCount: sql<number>`cast(count(case when ${auditLog.action} = 'auto_publish_model' then 1 end) as int)`,
        selectedAutoUpdatedPricesCount: sql<number>`cast(count(case when ${auditLog.action} = 'auto_approve_price' then 1 end) as int)`,
      })
      .from(auditLog)
      .where(and(gte(auditLog.createdAt, selectedStart), lt(auditLog.createdAt, selectedEnd))),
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
      .where(isNull(prices.effectiveTo))
      .orderBy(desc(prices.effectiveFrom), desc(prices.id)),
  ]);

  const priceByModelId = new Map<number, (typeof activePrices)[number]>();
  for (const p of activePrices) {
    if (!priceByModelId.has(p.modelId)) {
      priceByModelId.set(p.modelId, p);
    }
  }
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
      samePriceValue(live.inputPerMtok, payload.inputPerMtok) &&
      samePriceValue(live.outputPerMtok, payload.outputPerMtok);

    return { ...row, live, isNoChange: samePrice };
  });

  const days: AdminAnalytics["dailySeries"] = [];
  const dayMap = new Map<string, AdminAnalytics["dailySeries"][number]>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - i);
    const key = toDayKey(d);
    const label = d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    const entry = {
      date: key,
      label,
      staged: 0,
      approved: 0,
      rejected: 0,
      published: 0,
      autoPublished: 0,
      autoPublishedModels: 0,
      autoUpdatedPrices: 0,
    };
    days.push(entry);
    dayMap.set(key, entry);
  }

  let pendingTotal = 0;
  const byEntity = { model: 0, price: 0, score: 0 };
  for (const row of pendingByEntity) {
    const n = Number(row.pendingCount ?? 0);
    pendingTotal += n;
    if (row.entity === "model" || row.entity === "price" || row.entity === "score") {
      byEntity[row.entity] += n;
    }
  }

  for (const row of stagedByDay) {
    const bucket = dayMap.get(row.day);
    if (bucket) {
      bucket.staged += Number(row.stagedCount ?? 0);
    }
  }

  for (const row of auditByDay) {
    const bucket = dayMap.get(row.day);
    if (bucket) {
      const manual = Number(row.approvedCount ?? 0);
      const rejected = Number(row.rejectedCount ?? 0);
      const autoModels = Number(row.autoPublishedModelsCount ?? 0);
      const autoPrices = Number(row.autoUpdatedPricesCount ?? 0);
      bucket.approved += manual;
      bucket.rejected += rejected;
      bucket.autoPublishedModels += autoModels;
      bucket.autoUpdatedPrices += autoPrices;
      bucket.autoPublished = bucket.autoPublishedModels + bucket.autoUpdatedPrices;
      bucket.published = bucket.approved + bucket.autoPublished;
    }
  }

  const todayBucket = dayMap.get(todayKey);
  const selectedStagedRow = selectedStagedRows[0];
  const selectedAuditRow = selectedAuditRows[0];
  const selectedManualApproved = Number(selectedAuditRow?.selectedManualApprovedCount ?? 0);
  const selectedAutoModels = Number(selectedAuditRow?.selectedAutoPublishedModelsCount ?? 0);
  const selectedAutoPrices = Number(selectedAuditRow?.selectedAutoUpdatedPricesCount ?? 0);

  const analytics: AdminAnalytics = {
    today: {
      came: todayBucket?.staged ?? 0,
      approved: todayBucket?.approved ?? 0,
      rejected: todayBucket?.rejected ?? 0,
      pendingTotal,
      publishedTotal: todayBucket?.published ?? 0,
      autoPublishedModels: todayBucket?.autoPublishedModels ?? 0,
      autoUpdatedPrices: todayBucket?.autoUpdatedPrices ?? 0,
    },
    byEntity,
    dailySeries: days,
    selectedDay: {
      date: effectiveSelectedDate,
      label: selectedLabel,
      staged: Number(selectedStagedRow?.selectedStagedCount ?? 0),
      publishedTotal: selectedManualApproved + selectedAutoModels + selectedAutoPrices,
      autoPublishedModels: selectedAutoModels,
      autoUpdatedPrices: selectedAutoPrices,
      manualApproved: selectedManualApproved,
      rejected: Number(selectedAuditRow?.selectedRejectedCount ?? 0),
    },
  };

  return { rows: enrichedRows, recentAudit, analytics };
}

type StagingTx = Parameters<
  Parameters<ReturnType<typeof drizzle<typeof schema>>["transaction"]>[0]
>[0];

async function upsertPreferredScore(
  tx: StagingTx,
  params: {
    modelId: number;
    benchmarkSlug: string;
    benchmarkName: string;
    benchmarkPublisher: string;
    benchmarkKind: "independent" | "lab";
    benchmarkUrl: string;
    valueText: string | null;
    valueNum: string | null;
    unit: string | null;
    harness?: string | null;
    measuredAt: Date;
    sourceId: number;
  },
) {
  let [bench] = await tx
    .select({ id: benchmarks.id })
    .from(benchmarks)
    .where(eq(benchmarks.slug, params.benchmarkSlug))
    .limit(1);
  if (!bench) {
    await tx
      .insert(benchmarks)
      .values({
        slug: params.benchmarkSlug,
        name: params.benchmarkName,
        publisher: params.benchmarkPublisher,
        kind: params.benchmarkKind,
        url: params.benchmarkUrl,
      })
      .onConflictDoNothing({ target: benchmarks.slug });
    const [resolvedBench] = await tx
      .select({ id: benchmarks.id })
      .from(benchmarks)
      .where(eq(benchmarks.slug, params.benchmarkSlug))
      .limit(1);
    bench = resolvedBench;
  }
  if (!bench) {
    throw new StagingReviewError(`Failed to resolve benchmark "${params.benchmarkSlug}".`, 500);
  }

  await tx
    .update(scores)
    .set({ isPreferred: false })
    .where(
      and(
        eq(scores.modelId, params.modelId),
        eq(scores.benchmarkId, bench.id),
        eq(scores.isPreferred, true),
      ),
    );

  await tx.insert(scores).values({
    modelId: params.modelId,
    benchmarkId: bench.id,
    valueText: params.valueText,
    valueNum: params.valueNum,
    unit: params.unit,
    ...(params.harness !== undefined ? { harness: params.harness } : {}),
    isPreferred: true,
    measuredAt: params.measuredAt,
    sourceId: params.sourceId,
  });
}

export async function approveStagedChange(params: {
  id: number;
  actorGithubId: string;
  kind?: string;
  tier?: string;
  pool?: Pool;
  skipRevalidate?: boolean;
}) {
  const { id, actorGithubId, kind, tier, skipRevalidate = false } = params;
  if (kind && !(ALLOWED_KINDS as readonly string[]).includes(kind)) {
    throw new StagingReviewError(
      `Invalid kind "${kind}". Allowed: ${ALLOWED_KINDS.join(", ")}`,
      400,
    );
  }
  let normalizedTier: string | undefined;
  if (tier !== undefined) {
    // Strip ASCII control characters before validating tier syntax.
    const cleaned = tier.replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/i.test(cleaned)) {
      throw new StagingReviewError(`Invalid tier. Must match /^[a-z0-9][a-z0-9-]{0,31}$/i.`, 400);
    }
    normalizedTier = cleaned;
  }

  const ownsPool = !params.pool;
  const pool = params.pool ?? createStagingReviewPool();
  const db = drizzle(pool, { schema });
  const now = new Date();

  try {
    await db.transaction(async (tx) => {
      // Atomically claim the pending row to prevent duplicate concurrent approvals
      const [row] = await tx
        .update(stagingChanges)
        .set({ state: "approved" })
        .where(and(eq(stagingChanges.id, id), eq(stagingChanges.state, "pending")))
        .returning();

      if (!row) {
        const [existing] = await tx
          .select({ state: stagingChanges.state })
          .from(stagingChanges)
          .where(eq(stagingChanges.id, id))
          .limit(1);
        if (!existing) {
          throw new StagingReviewError(`Staging change #${id} not found.`, 404);
        }
        throw new StagingReviewError(`Staging change #${id} is already ${existing.state}.`, 409);
      }

      const payload = (row.payload ?? {}) as Record<string, unknown>;
      const slug = String(payload.slug ?? "");
      const name = String(payload.name ?? slug);
      const sourceUrl = validateHttpsUrl(
        payload.sourceUrl ?? "https://openrouter.ai/api/v1/models",
        "sourceUrl",
      );
      const sourcePublisher = String(payload.sourcePublisher ?? "OpenRouter");
      const fetchedAt = parseOptionalDate(payload.fetchedAt, now);

      const existingSource = await tx
        .select({ id: sources.id })
        .from(sources)
        .where(and(eq(sources.url, sourceUrl), eq(sources.publisher, sourcePublisher)))
        .limit(1);

      let sourceId = existingSource[0]?.id;
      if (!sourceId) {
        await tx
          .insert(sources)
          .values({
            url: sourceUrl,
            publisher: sourcePublisher,
            title: `${name} (${sourcePublisher})`,
            fetchedAt,
          })
          .onConflictDoNothing();
        const [resolvedSource] = await tx
          .select({ id: sources.id })
          .from(sources)
          .where(and(eq(sources.url, sourceUrl), eq(sources.publisher, sourcePublisher)))
          .limit(1);
        if (!resolvedSource) throw new StagingReviewError("Failed to create source row.", 500);
        sourceId = resolvedSource.id;
      }

      let targetModelId = row.entityId;

      if (slug) {
        await lockModelSlugWrite(tx, slug);
      }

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
              tier: normalizedTier ?? "Reviewed",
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
              releasedAt: payload.releasedAt ? parseOptionalDate(payload.releasedAt, now) : null,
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

      if (!targetModelId && slug && (row.entity === "price" || row.entity === "score")) {
        const [existingModel] = await tx
          .select({ id: models.id })
          .from(models)
          .where(eq(models.slug, slug))
          .limit(1);
        if (existingModel) {
          targetModelId = existingModel.id;
        }
      }

      if (row.entity === "score" && !targetModelId) {
        throw new StagingReviewError(`Target model not found for staged score #${id}.`, 400);
      }

      if (row.entity === "price" && !targetModelId) {
        throw new StagingReviewError(`Target model not found for staged price #${id}.`, 400);
      }

      if (targetModelId) {
        await lockModelWrite(tx, targetModelId);
      }

      const hasIn = payload.inputPerMtok !== undefined;
      const hasOut = payload.outputPerMtok !== undefined;
      const hasCached = payload.cachedInputPerMtok !== undefined;
      const hasAnyPriceField =
        payload.inputPerMtok != null ||
        payload.outputPerMtok != null ||
        payload.cachedInputPerMtok != null;

      if (row.entity === "price" && !hasAnyPriceField) {
        throw new StagingReviewError(
          `Staged price #${id} has no valid price fields to apply.`,
          400,
        );
      }

      if (targetModelId && (row.entity === "model" || row.entity === "price") && hasAnyPriceField) {
        const nextInParsed = hasIn
          ? parseStrictPriceField(payload.inputPerMtok, "inputPerMtok")
          : undefined;
        const nextOutParsed = hasOut
          ? parseStrictPriceField(payload.outputPerMtok, "outputPerMtok")
          : undefined;
        const nextCachedParsed = hasCached
          ? parseStrictPriceField(payload.cachedInputPerMtok, "cachedInputPerMtok")
          : undefined;

        const [prevActivePrice] = await tx
          .select({
            id: prices.id,
            effectiveTo: prices.effectiveTo,
            inputPerMtok: prices.inputPerMtok,
            outputPerMtok: prices.outputPerMtok,
            cachedInputPerMtok: prices.cachedInputPerMtok,
          })
          .from(prices)
          .where(and(eq(prices.modelId, targetModelId), isNull(prices.effectiveTo)))
          .orderBy(desc(prices.effectiveFrom), desc(prices.id))
          .limit(1);

        await tx
          .update(prices)
          .set({ effectiveTo: now })
          .where(and(eq(prices.modelId, targetModelId), isNull(prices.effectiveTo)));

        const nextIn =
          nextInParsed !== undefined
            ? nextInParsed
            : parsePriceNullable(prevActivePrice?.inputPerMtok);
        const nextOut =
          nextOutParsed !== undefined
            ? nextOutParsed
            : parsePriceNullable(prevActivePrice?.outputPerMtok);
        const nextCached =
          nextCachedParsed !== undefined
            ? nextCachedParsed
            : parsePriceNullable(prevActivePrice?.cachedInputPerMtok);

        const [insertedPrice] = await tx
          .insert(prices)
          .values({
            modelId: targetModelId,
            inputPerMtok: nextIn !== null ? String(nextIn) : null,
            outputPerMtok: nextOut !== null ? String(nextOut) : null,
            cachedInputPerMtok: nextCached !== null ? String(nextCached) : null,
            notes: "verified: admin-approved",
            isPreferred: true,
            effectiveFrom: now,
            effectiveTo: null,
            lastCheckedAt: now,
            sourceId,
          })
          .returning({ id: prices.id });

        let changelogId: number | null = null;
        if (row.entity === "price") {
          const prevIn =
            prevActivePrice?.inputPerMtok != null ? Number(prevActivePrice.inputPerMtok) : null;
          const prevOut =
            prevActivePrice?.outputPerMtok != null ? Number(prevActivePrice.outputPerMtok) : null;
          const deltaText =
            prevIn !== null && prevOut !== null && nextIn !== null && nextOut !== null
              ? `$${prevIn} / $${prevOut} → $${nextIn} / $${nextOut}`
              : null;
          const [insertedChangelog] = await tx
            .insert(changelog)
            .values({
              modelId: targetModelId,
              kind: "price",
              summary: deltaText
                ? `Updated pricing for ${name}: ${deltaText} (${sourcePublisher})`
                : `Updated pricing for ${name} (${sourcePublisher})`,
              happenedAt: now,
            })
            .returning({ id: changelog.id });
          changelogId = insertedChangelog?.id ?? null;
        }

        if (insertedPrice?.id) {
          await tx.insert(publishSnapshots).values({
            stagingChangeId: id,
            modelId: targetModelId,
            previousPriceId: prevActivePrice?.id ?? null,
            previousEffectiveTo: prevActivePrice?.effectiveTo ?? null,
            newPriceId: insertedPrice.id,
            changelogId,
            snapshotData: {
              slug: slug ?? String(targetModelId),
              name,
              source: sourcePublisher,
              previous: prevActivePrice
                ? {
                    inputPerMtok: prevActivePrice.inputPerMtok,
                    outputPerMtok: prevActivePrice.outputPerMtok,
                  }
                : null,
              next: { inputPerMtok: nextIn, outputPerMtok: nextOut },
            },
            createdBy: actorGithubId,
          });
        }
      }

      if (targetModelId && payload.aaScores && typeof payload.aaScores === "object") {
        const aa = payload.aaScores as Record<string, unknown>;
        const pairs: Array<[string, string, unknown, string]> = [
          [
            "aa-intelligence-index",
            "Artificial Analysis Intelligence Index",
            aa.intelligenceIndex,
            "index",
          ],
          ["aa-coding-index", "Artificial Analysis Coding Index", aa.codingIndex, "index"],
          ["aa-agentic-index", "Artificial Analysis Agentic Index", aa.agenticIndex, "index"],
          ["aa-output-speed", "Artificial Analysis Output Speed", aa.outputTokensPerSec, "tok/s"],
          ["aa-ttft", "Artificial Analysis Time to First Token", aa.ttftSeconds, "s"],
        ];
        const measuredAt = parseOptionalDate(aa.measuredAt, now);
        for (const [bSlug, bName, val, unit] of pairs) {
          if (typeof val !== "number" || !Number.isFinite(val)) continue;
          await upsertPreferredScore(tx, {
            modelId: targetModelId,
            benchmarkSlug: bSlug,
            benchmarkName: bName,
            benchmarkPublisher: "Artificial Analysis",
            benchmarkKind: "independent",
            benchmarkUrl: "https://artificialanalysis.ai",
            valueText: String(val),
            valueNum: String(val),
            unit,
            measuredAt,
            sourceId,
          });
        }
      } else if (
        targetModelId &&
        row.entity === "score" &&
        typeof payload.benchmarkSlug === "string" &&
        payload.benchmarkSlug.trim() !== ""
      ) {
        const benchmarkSlug = payload.benchmarkSlug.trim();
        const benchmarkName =
          typeof payload.benchmarkName === "string" && payload.benchmarkName.trim() !== ""
            ? payload.benchmarkName.trim()
            : benchmarkSlug;
        const rawKind = payload.benchmarkKind;
        if (
          rawKind !== undefined &&
          rawKind !== null &&
          rawKind !== "independent" &&
          rawKind !== "lab"
        ) {
          throw new StagingReviewError(`Invalid benchmarkKind "${String(rawKind)}".`, 400);
        }
        const benchmarkKind: "independent" | "lab" = rawKind === "lab" ? "lab" : "independent";

        let numericValue: number | null = null;
        if (typeof payload.valueNum === "number" && Number.isFinite(payload.valueNum)) {
          numericValue = payload.valueNum;
        } else if (
          typeof payload.valueNum === "string" &&
          payload.valueNum.trim() !== "" &&
          Number.isFinite(Number(payload.valueNum))
        ) {
          numericValue = Number(payload.valueNum);
        }
        if (numericValue !== null && Math.abs(numericValue) >= MAX_ABS_SCORE_VALUE) {
          throw new StagingReviewError(`Invalid score valueNum: out of bounds.`, 400);
        }

        let textValue: string | null = null;
        if (typeof payload.valueText === "string" && payload.valueText.trim() !== "") {
          textValue = payload.valueText.trim();
        } else if (typeof payload.valueText === "number" && Number.isFinite(payload.valueText)) {
          textValue = String(payload.valueText);
        } else if (numericValue !== null) {
          textValue = String(numericValue);
        }

        if (textValue === null && numericValue === null) {
          throw new StagingReviewError(
            `Staged score #${id} is missing valueText and valueNum.`,
            400,
          );
        }

        const unit =
          typeof payload.unit === "string" && payload.unit.trim() !== ""
            ? payload.unit.trim()
            : null;
        const harness =
          typeof payload.harness === "string" && payload.harness.trim() !== ""
            ? payload.harness.trim()
            : null;
        let measuredAt = now;
        if (payload.measuredAt != null) {
          const parsedDate = new Date(String(payload.measuredAt));
          if (!Number.isNaN(parsedDate.getTime())) {
            measuredAt = parsedDate;
          }
        }
        const benchmarkPublisher =
          typeof payload.benchmarkPublisher === "string" && payload.benchmarkPublisher.trim() !== ""
            ? payload.benchmarkPublisher.trim()
            : sourcePublisher;
        const benchmarkUrl = validateHttpsUrl(
          typeof payload.benchmarkUrl === "string" && payload.benchmarkUrl.trim() !== ""
            ? payload.benchmarkUrl.trim()
            : sourceUrl,
          "benchmarkUrl",
        );

        await upsertPreferredScore(tx, {
          modelId: targetModelId,
          benchmarkSlug,
          benchmarkName,
          benchmarkPublisher,
          benchmarkKind,
          benchmarkUrl,
          valueText: textValue,
          valueNum: numericValue !== null ? String(numericValue) : null,
          unit,
          harness,
          measuredAt,
          sourceId,
        });
      } else if (row.entity === "score") {
        throw new StagingReviewError(
          `Staged score #${id} is missing aaScores or benchmarkSlug.`,
          400,
        );
      }

      await tx.insert(auditLog).values({
        actorGithubId,
        action: "approve",
        targetType: "staging_change",
        targetId: String(id),
        details: {
          entity: row.entity,
          slug,
          kind: kind ?? null,
          tier: normalizedTier ?? null,
          modelId: targetModelId,
        },
      });
    });

    if (!skipRevalidate) {
      revalidatePublicModelsCache();
    }
  } finally {
    if (ownsPool) {
      await pool.end();
    }
  }
}

export async function rejectStagedChange(params: {
  id: number;
  actorGithubId: string;
  reason?: string;
  pool?: Pool;
}) {
  const { id, actorGithubId, reason } = params;
  const ownsPool = !params.pool;
  const pool = params.pool ?? createStagingReviewPool();
  const db = drizzle(pool, { schema });

  try {
    await db.transaction(async (tx) => {
      // Atomically claim the pending row to prevent concurrent approve/reject races
      const [row] = await tx
        .update(stagingChanges)
        .set({ state: "rejected" })
        .where(and(eq(stagingChanges.id, id), eq(stagingChanges.state, "pending")))
        .returning();
      if (!row) {
        const [existing] = await tx
          .select({ state: stagingChanges.state })
          .from(stagingChanges)
          .where(eq(stagingChanges.id, id))
          .limit(1);
        if (!existing) {
          throw new StagingReviewError(`Staging change #${id} not found.`, 404);
        }
        throw new StagingReviewError(`Staging change #${id} is already ${existing.state}.`, 409);
      }

      await tx.insert(auditLog).values({
        actorGithubId,
        action: "reject",
        targetType: "staging_change",
        targetId: String(id),
        details: { entity: row.entity, reason: reason?.slice(0, 300) ?? null },
      });
    });
  } finally {
    if (ownsPool) {
      await pool.end();
    }
  }
}
