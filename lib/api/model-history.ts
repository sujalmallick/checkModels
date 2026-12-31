import { unstable_cache } from "next/cache";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { modelTag } from "@/lib/cache/tags";
import { stripAaNoteSegments } from "@/lib/api/models-payload";
import { MODELS } from "@/lib/data/models";
import { DatabaseUnavailableError, getModel } from "@/lib/data/repository";
import { createDbClient } from "@/lib/db";
import { benchmarks, changelog, companies, models, prices, scores, sources } from "@/lib/db/schema";
import { logError } from "@/lib/logging";
import { computeBlendedPrice } from "@/lib/pricing";

export const HistorySlugSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9-]+$/);

export const HistoryQuerySchema = z
  .object({
    type: z.enum(["all", "prices", "scores", "events"]).default("all"),
    limit: z
      .string()
      .regex(/^[1-9]\d{0,2}$/)
      .transform(Number)
      .refine((n) => n >= 1 && n <= 200, "limit must be between 1 and 200")
      .default(50),
  })
  .strict();

export interface PublicHistoryPricePoint {
  id: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  lastCheckedAt: string | null;
  inputPerMtok: number | null;
  outputPerMtok: number | null;
  cachedInputPerMtok: number | null;
  blendedPerMtok: number | null;
  sourceUrl: string | null;
  sourcePublisher: string | null;
}

export interface PublicHistoryScorePoint {
  id: number;
  benchmarkSlug: string;
  benchmarkName: string;
  kind: "independent" | "lab";
  valueText: string;
  valueNum: number | null;
  unit: string | null;
  isPreferred: boolean;
  measuredAt: string;
  sourceUrl: string | null;
}

export interface PublicHistoryEvent {
  id: number;
  kind: "price" | "release" | "deprecation";
  summary: string;
  happenedAt: string;
}

export interface PublicModelHistoryPayload {
  version: "v1";
  model: {
    slug: string;
    name: string;
    companySlug: string;
    companyName: string;
  };
  prices: PublicHistoryPricePoint[];
  scores: PublicHistoryScorePoint[];
  events: PublicHistoryEvent[];
  truncated: {
    prices: boolean;
    scores: boolean;
    events: boolean;
  };
}

function isSafeHttpsUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function isArtificialAnalysisUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "artificialanalysis.ai" || host.endsWith(".artificialanalysis.ai");
  } catch {
    return false;
  }
}

function isArtificialAnalysisEntry(
  benchmarkSlug: string,
  publisher: string | null | undefined,
  sourceUrl: string | null | undefined,
): boolean {
  if (benchmarkSlug === "aa-intelligence-index" || benchmarkSlug.startsWith("aa-")) {
    return true;
  }
  if ((publisher ?? "").toLowerCase().includes("artificial analysis")) {
    return true;
  }
  return isArtificialAnalysisUrl(sourceUrl);
}

function hasDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL;
  return Boolean(url && !url.includes("replace-with"));
}

/**
 * Dedicated history query that distinguishes missing models (`null` -> 404)
 * from database outages (`DatabaseUnavailableError` -> 503).
 */
export async function fetchPublicModelHistory(params: {
  slug: string;
  type: "all" | "prices" | "scores" | "events";
  limit: number;
}): Promise<PublicModelHistoryPayload | null> {
  const { slug, type, limit } = params;

  if (!hasDatabaseConfigured()) {
    const m = MODELS.find((item) => item.slug === slug);
    if (!m) return null;

    const pricesOut: PublicHistoryPricePoint[] =
      (type === "all" || type === "prices") &&
      !isArtificialAnalysisUrl(m.priceSourceUrl) &&
      !(m.priceSourcePublisher ?? "").toLowerCase().includes("artificial analysis")
        ? [
            {
              id: 1,
              effectiveFrom: m.priceCheckedAt ?? m.releasedAt,
              effectiveTo: null,
              lastCheckedAt: m.priceCheckedAt,
              inputPerMtok: m.inputPerMtok,
              outputPerMtok: m.outputPerMtok,
              cachedInputPerMtok: m.cachedInputPerMtok,
              blendedPerMtok: computeBlendedPrice(m.inputPerMtok, m.outputPerMtok),
              sourceUrl: isSafeHttpsUrl(m.priceSourceUrl),
              sourcePublisher: m.priceSourcePublisher ?? null,
            },
          ]
        : [];

    const allScoresOut: PublicHistoryScorePoint[] =
      type === "all" || type === "scores"
        ? m.scores
            .filter((s) => !isArtificialAnalysisEntry(s.benchmarkSlug, s.publisher, s.sourceUrl))
            .map((s, idx) => {
              const cleanedText =
                s.benchmarkSlug === "seed-reported-notes"
                  ? stripAaNoteSegments(s.valueText)
                  : s.valueText;
              if (cleanedText === null && s.valueNum === null) return null;
              return {
                id: idx + 1,
                benchmarkSlug: s.benchmarkSlug,
                benchmarkName: s.benchmarkName,
                kind: s.kind,
                valueText: cleanedText ?? "",
                valueNum: s.valueNum,
                unit: s.unit,
                isPreferred: true,
                measuredAt: s.measuredAt,
                sourceUrl: isSafeHttpsUrl(s.sourceUrl),
              };
            })
            .filter((x): x is PublicHistoryScorePoint => x !== null)
        : [];
    const scoresOut = allScoresOut.slice(0, limit);

    return {
      version: "v1",
      model: {
        slug: m.slug,
        name: m.name,
        companySlug: m.companySlug,
        companyName: m.companyName,
      },
      prices: pricesOut,
      scores: scoresOut,
      events: [],
      truncated: {
        prices: false,
        scores: allScoresOut.length > limit,
        events: false,
      },
    };
  }

  const { db, client } = createDbClient();
  try {
    const [modelRow] = await db
      .select({
        id: models.id,
        slug: models.slug,
        name: models.name,
        companySlug: companies.slug,
        companyName: companies.name,
      })
      .from(models)
      .innerJoin(companies, eq(models.companyId, companies.id))
      .where(eq(models.slug, slug))
      .limit(1);

    if (!modelRow) {
      return null;
    }

    const queryLimit = limit + 1;
    const [priceRowsRaw, scoreRowsRaw, eventRowsRaw] = await Promise.all([
      type === "all" || type === "prices"
        ? db
            .select({
              id: prices.id,
              effectiveFrom: prices.effectiveFrom,
              effectiveTo: prices.effectiveTo,
              lastCheckedAt: prices.lastCheckedAt,
              inputPerMtok: prices.inputPerMtok,
              outputPerMtok: prices.outputPerMtok,
              cachedInputPerMtok: prices.cachedInputPerMtok,
              sourceUrl: sources.url,
              sourcePublisher: sources.publisher,
            })
            .from(prices)
            .innerJoin(sources, eq(prices.sourceId, sources.id))
            .where(eq(prices.modelId, modelRow.id))
            .orderBy(desc(prices.effectiveFrom), desc(prices.id))
            .limit(queryLimit)
        : Promise.resolve([]),
      type === "all" || type === "scores"
        ? db
            .select({
              id: scores.id,
              benchmarkSlug: benchmarks.slug,
              benchmarkName: benchmarks.name,
              publisher: benchmarks.publisher,
              kind: benchmarks.kind,
              valueText: scores.valueText,
              valueNum: scores.valueNum,
              unit: scores.unit,
              isPreferred: scores.isPreferred,
              measuredAt: scores.measuredAt,
              sourceUrl: sources.url,
            })
            .from(scores)
            .innerJoin(benchmarks, eq(scores.benchmarkId, benchmarks.id))
            .innerJoin(sources, eq(scores.sourceId, sources.id))
            .where(eq(scores.modelId, modelRow.id))
            .orderBy(desc(scores.measuredAt), desc(scores.id))
            .limit(queryLimit)
        : Promise.resolve([]),
      type === "all" || type === "events"
        ? db
            .select({
              id: changelog.id,
              kind: changelog.kind,
              summary: changelog.summary,
              happenedAt: changelog.happenedAt,
            })
            .from(changelog)
            .where(eq(changelog.modelId, modelRow.id))
            .orderBy(desc(changelog.happenedAt), asc(changelog.id))
            .limit(queryLimit)
        : Promise.resolve([]),
    ]);

    const pricesTruncated = priceRowsRaw.length > limit;
    const scoresTruncated = scoreRowsRaw.length > limit;
    const eventsTruncated = eventRowsRaw.length > limit;
    const priceRows = priceRowsRaw.slice(0, limit);
    const scoreRows = scoreRowsRaw.slice(0, limit);
    const eventRows = eventRowsRaw.slice(0, limit);

    const pricesOut: PublicHistoryPricePoint[] = priceRows
      .filter(
        (r) =>
          !isArtificialAnalysisUrl(r.sourceUrl) &&
          !(r.sourcePublisher ?? "").toLowerCase().includes("artificial analysis"),
      )
      .map((r) => {
        const inp = r.inputPerMtok !== null ? Number(r.inputPerMtok) : null;
        const out = r.outputPerMtok !== null ? Number(r.outputPerMtok) : null;
        const cached = r.cachedInputPerMtok !== null ? Number(r.cachedInputPerMtok) : null;
        return {
          id: r.id,
          effectiveFrom: r.effectiveFrom.toISOString(),
          effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString() : null,
          lastCheckedAt: r.lastCheckedAt ? r.lastCheckedAt.toISOString() : null,
          inputPerMtok: inp,
          outputPerMtok: out,
          cachedInputPerMtok: cached,
          blendedPerMtok: computeBlendedPrice(inp, out),
          sourceUrl: isSafeHttpsUrl(r.sourceUrl),
          sourcePublisher: r.sourcePublisher,
        };
      });

    const scoresOut: PublicHistoryScorePoint[] = [];
    for (const s of scoreRows) {
      if (isArtificialAnalysisEntry(s.benchmarkSlug, s.publisher, s.sourceUrl)) {
        continue;
      }
      const rawText = s.valueText ?? (s.valueNum !== null ? String(Number(s.valueNum)) : "");
      const cleanedText =
        s.benchmarkSlug === "seed-reported-notes" ? stripAaNoteSegments(rawText) : rawText;
      if (cleanedText === null && s.valueNum === null) {
        continue;
      }
      scoresOut.push({
        id: s.id,
        benchmarkSlug: s.benchmarkSlug,
        benchmarkName: s.benchmarkName,
        kind: s.kind,
        valueText: cleanedText ?? "",
        valueNum: s.valueNum !== null ? Number(s.valueNum) : null,
        unit: s.unit,
        isPreferred: s.isPreferred,
        measuredAt: s.measuredAt.toISOString(),
        sourceUrl: isSafeHttpsUrl(s.sourceUrl),
      });
    }

    const eventsOut: PublicHistoryEvent[] = eventRows
      .filter(
        (e) =>
          !/artificial\s+analysis|\baa\s+(intelligence|coding|agentic)\s+index\b/i.test(e.summary),
      )
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        summary: e.summary,
        happenedAt: e.happenedAt.toISOString(),
      }));

    return {
      version: "v1",
      model: {
        slug: modelRow.slug,
        name: modelRow.name,
        companySlug: modelRow.companySlug,
        companyName: modelRow.companyName,
      },
      prices: pricesOut,
      scores: scoresOut,
      events: eventsOut,
      truncated: {
        prices: pricesTruncated,
        scores: scoresTruncated,
        events: eventsTruncated,
      },
    };
  } catch (err) {
    logError("api_model_history_db_failed", {
      slug,
      message: err instanceof Error ? err.message : "unknown",
    });
    throw new DatabaseUnavailableError();
  } finally {
    await client.end();
  }
}

const MAX_HISTORY_CACHE_LIMIT = 200;

function sliceCachedHistory(
  payload: PublicModelHistoryPayload,
  limit: number,
): PublicModelHistoryPayload {
  const pricesOut = payload.prices.slice(0, limit);
  const scoresOut = payload.scores.slice(0, limit);
  const eventsOut = payload.events.slice(0, limit);
  return {
    ...payload,
    prices: pricesOut,
    scores: scoresOut,
    events: eventsOut,
    truncated: {
      prices: payload.truncated.prices || payload.prices.length > limit,
      scores: payload.truncated.scores || payload.scores.length > limit,
      events: payload.truncated.events || payload.events.length > limit,
    },
  };
}

export async function getCachedPublicModelHistory(params: {
  slug: string;
  type: "all" | "prices" | "scores" | "events";
  limit: number;
}): Promise<PublicModelHistoryPayload | null> {
  // Verify slug exists in the public catalog before creating an unstable_cache entry
  // so random non-existent slugs cannot pollute the Data Cache.
  const existing = await getModel(params.slug);
  if (!existing) return null;

  try {
    const cached = unstable_cache(
      () =>
        fetchPublicModelHistory({
          slug: params.slug,
          type: params.type,
          limit: MAX_HISTORY_CACHE_LIMIT,
        }),
      [`api:v1:model-history:${params.slug}:${params.type}`],
      { tags: [modelTag(params.slug)], revalidate: 3600 },
    );
    const full = await cached();
    return full ? sliceCachedHistory(full, params.limit) : null;
  } catch (err) {
    if (err instanceof Error && err.message.includes("incrementalCache missing")) {
      return fetchPublicModelHistory(params);
    }
    throw err;
  }
}
