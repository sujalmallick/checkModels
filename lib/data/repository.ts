import { unstable_cache } from "next/cache";
import { asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { getCompanyPalette } from "@/lib/brand";
import { COMPANIES, MODELS } from "@/lib/data/models";
import type { CompanyItem, CompanySlug, ModelItem, ModelPriceHistoryPoint } from "@/lib/data/types";
import { computeBlendedPrice } from "@/lib/pricing";
import { isOpenRouterSourceUrl, stripMarkdownLinks } from "@/lib/model-display";
import { isMergedModelStatus, mergedTargetSlug } from "@/lib/model-identity";
import { createDbClient } from "@/lib/db";
import { companies, models, prices, scores, benchmarks, sources, syncRuns } from "@/lib/db/schema";
import { MODELS_PUBLIC_TAG, modelTag } from "@/lib/cache/tags";
import { logError } from "@/lib/logging";

const FALLBACK_COMPANY_META = new Map(COMPANIES.map((c) => [c.slug, c]));
const FALLBACK_MODEL_META = new Map(MODELS.map((m) => [m.slug, m]));
const LAST_GOOD_TTL_MS = 60_000;

let lastGoodCompanies: { data: CompanyItem[]; fetchedAt: number } | null = null;
let lastGoodModels: { data: ModelItem[]; fetchedAt: number } | null = null;

export class DatabaseUnavailableError extends Error {
  constructor(message = "Database is temporarily unavailable.") {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

export interface ActivePriceMeta {
  effectiveFrom: Date;
  lastCheckedAt?: Date | null;
  notes: string | null;
  sourceUrl: string | null;
  sourcePublisher: string | null;
}

export function resolvePriceCheckedAt(
  price: ActivePriceMeta | undefined,
  modelMeta: Pick<ModelItem, "priceCheckedAt"> | undefined,
): string | null {
  if (
    price &&
    (price.lastCheckedAt ||
      price.notes?.includes("verified:") ||
      isOpenRouterSourceUrl(price.sourceUrl) ||
      price.sourcePublisher === "OpenRouter" ||
      !modelMeta ||
      modelMeta.priceCheckedAt !== null)
  ) {
    return (price.lastCheckedAt ?? price.effectiveFrom).toISOString().slice(0, 10);
  }
  return modelMeta?.priceCheckedAt ?? null;
}

function parseFiniteNonNegative(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function hasDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && !url.includes("replace-with"));
}

async function fetchCompaniesFromDb(): Promise<CompanyItem[]> {
  if (!hasDatabaseConfigured()) {
    return COMPANIES;
  }

  const { db, client } = createDbClient();
  try {
    const rows = await db
      .select({
        slug: companies.slug,
        name: companies.name,
        website: companies.website,
        blurb: companies.blurb,
        sortOrder: companies.sortOrder,
      })
      .from(companies)
      .orderBy(asc(companies.sortOrder));
    if (rows.length === 0) {
      throw new DatabaseUnavailableError("Companies table is empty.");
    }

    return rows.map((row) => {
      const slug = row.slug as CompanySlug;
      const meta = FALLBACK_COMPANY_META.get(slug);
      const palette = getCompanyPalette(slug);
      return {
        slug,
        name: row.name,
        website: row.website ?? meta?.website ?? "",
        blurb: row.blurb ?? meta?.blurb ?? "",
        guide: meta?.guide ?? "",
        accentColor: palette.accent,
        surfaceBg: palette.cardBg,
        surfaceInk: palette.cardInk,
        sortOrder: row.sortOrder,
      };
    });
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) throw err;
    logError("repository_fetch_companies_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    throw new DatabaseUnavailableError();
  } finally {
    await client.end();
  }
}

async function fetchModelsFromDb(): Promise<ModelItem[]> {
  if (!hasDatabaseConfigured()) {
    return MODELS.filter((m) => !isMergedModelStatus(m.status)).map((m) => ({
      ...m,
      description: stripMarkdownLinks(m.description ?? ""),
    }));
  }

  const { db, client } = createDbClient();
  try {
    const [modelRows, companyRows, activePrices, scoreRows] = await Promise.all([
      db
        .select({
          id: models.id,
          companyId: models.companyId,
          slug: models.slug,
          name: models.name,
          family: models.family,
          apiId: models.apiId,
          tier: models.tier,
          status: models.status,
          modalitiesIn: models.modalitiesIn,
          modalitiesOut: models.modalitiesOut,
          contextTokens: models.contextTokens,
          maxOutputTokens: models.maxOutputTokens,
          openWeights: models.openWeights,
          license: models.license,
          releasedAt: models.releasedAt,
          bestFor: models.bestFor,
          description: models.description,
        })
        .from(models)
        .orderBy(desc(models.releasedAt)),
      db
        .select({
          id: companies.id,
          slug: companies.slug,
          name: companies.name,
          website: companies.website,
        })
        .from(companies),
      db
        .select({
          modelId: prices.modelId,
          inputPerMtok: prices.inputPerMtok,
          outputPerMtok: prices.outputPerMtok,
          cachedInputPerMtok: prices.cachedInputPerMtok,
          effectiveFrom: prices.effectiveFrom,
          lastCheckedAt: prices.lastCheckedAt,
          notes: prices.notes,
          sourceUrl: sources.url,
          sourcePublisher: sources.publisher,
        })
        .from(prices)
        .innerJoin(sources, eq(prices.sourceId, sources.id))
        .where(isNull(prices.effectiveTo))
        .orderBy(desc(prices.effectiveFrom), desc(prices.id)),
      db
        .select({
          modelId: scores.modelId,
          benchmarkSlug: benchmarks.slug,
          benchmarkName: benchmarks.name,
          publisher: benchmarks.publisher,
          kind: benchmarks.kind,
          valueText: scores.valueText,
          valueNum: scores.valueNum,
          unit: scores.unit,
          measuredAt: scores.measuredAt,
          sourceUrl: sources.url,
          description: benchmarks.description,
        })
        .from(scores)
        .innerJoin(benchmarks, eq(scores.benchmarkId, benchmarks.id))
        .innerJoin(sources, eq(scores.sourceId, sources.id))
        .where(eq(scores.isPreferred, true))
        .orderBy(desc(scores.measuredAt), desc(scores.id)),
    ]);

    if (modelRows.length === 0) {
      throw new DatabaseUnavailableError("Models table is empty.");
    }

    const companyById = new Map(companyRows.map((c) => [c.id, c]));
    const priceByModelId = new Map<number, (typeof activePrices)[number]>();
    for (const p of activePrices) {
      if (!priceByModelId.has(p.modelId)) {
        priceByModelId.set(p.modelId, p);
      }
    }

    const scoresByModelId = new Map<number, ModelItem["scores"]>();
    for (const s of scoreRows) {
      const parsedValue = s.valueNum !== null ? Number(s.valueNum) : null;
      const valueNum = parsedValue !== null && Number.isFinite(parsedValue) ? parsedValue : null;
      const list = scoresByModelId.get(s.modelId) ?? [];
      list.push({
        benchmarkSlug: s.benchmarkSlug,
        benchmarkName: s.benchmarkName,
        publisher: s.publisher,
        kind: s.kind,
        valueText: s.valueText ?? (valueNum !== null ? String(valueNum) : "—"),
        valueNum,
        unit: s.unit,
        measuredAt: s.measuredAt.toISOString().slice(0, 10),
        sourceUrl: s.sourceUrl,
        glossaryNote: s.description ?? "",
      });
      scoresByModelId.set(s.modelId, list);
    }

    return modelRows
      .filter((row) => !isMergedModelStatus(row.status))
      .map((row) => {
        const comp = companyById.get(row.companyId);
        if (!comp) {
          throw new DatabaseUnavailableError(
            `Company row ${row.companyId} missing for model ${row.slug}; refusing to misattribute.`,
          );
        }
        const compSlug = comp.slug as CompanySlug;
        const compMeta = FALLBACK_COMPANY_META.get(compSlug);
        const palette = getCompanyPalette(compSlug);
        const modelMeta = FALLBACK_MODEL_META.get(row.slug);
        const price = priceByModelId.get(row.id);
        const modelScores = scoresByModelId.get(row.id) ?? [];
        const aaIndexScore = modelScores.find((s) => s.benchmarkSlug === "aa-intelligence-index");
        const aaSpeedScore = modelScores.find((s) => s.benchmarkSlug === "aa-output-speed");
        const aaTtftScore = modelScores.find((s) => s.benchmarkSlug === "aa-ttft");

        return {
          slug: row.slug,
          companySlug: compSlug,
          companyName: comp?.name ?? compMeta?.name ?? compSlug,
          name: row.name,
          family: row.family ?? row.name,
          apiId: row.apiId,
          tier: row.tier === "Live" ? "General" : (row.tier ?? "General"),
          status: row.status ?? modelMeta?.status ?? "active",
          modalitiesIn: row.modalitiesIn,
          modalitiesOut: row.modalitiesOut,
          contextTokens: row.contextTokens,
          maxOutputTokens: row.maxOutputTokens,
          openWeights: row.openWeights,
          license: row.license,
          parameterCountB: modelMeta?.parameterCountB ?? null,
          releasedAt: row.releasedAt ? row.releasedAt.toISOString().slice(0, 10) : "—",
          bestFor: row.bestFor ?? "",
          description: stripMarkdownLinks(row.description ?? ""),
          inputPerMtok: parseFiniteNonNegative(price?.inputPerMtok),
          outputPerMtok: parseFiniteNonNegative(price?.outputPerMtok),
          cachedInputPerMtok: parseFiniteNonNegative(price?.cachedInputPerMtok),
          intelligenceIndex: aaIndexScore?.valueNum ?? null,
          intelligenceIndexName: aaIndexScore ? aaIndexScore.benchmarkName : null,
          intelligenceIndexDate: aaIndexScore ? aaIndexScore.measuredAt : null,
          intelligenceIndexVersion: null,
          intelligenceIndexVariant: null,
          speedTokensPerSec: aaSpeedScore?.valueNum ?? null,
          ttftSeconds: aaTtftScore?.valueNum ?? null,
          priceSourceUrl: price?.sourceUrl ?? modelMeta?.priceSourceUrl ?? "",
          priceSourcePublisher: price?.sourcePublisher ?? null,
          priceCheckedAt: resolvePriceCheckedAt(price, modelMeta),
          lastCheckedAt: price?.lastCheckedAt
            ? price.lastCheckedAt.toISOString().slice(0, 10)
            : resolvePriceCheckedAt(price, modelMeta),
          providerDocsUrl: modelMeta?.providerDocsUrl ?? comp.website ?? "",
          cardBg: palette.cardBg,
          cardSpine: palette.cardSpine,
          cardInk: palette.cardInk,
          baseTiltDeg: modelMeta?.baseTiltDeg ?? 0,
          scores: modelScores,
        };
      });
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) throw err;
    logError("repository_fetch_models_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    throw new DatabaseUnavailableError();
  } finally {
    await client.end();
  }
}

async function fetchLastUpdatedLabelFromDb(): Promise<string> {
  if (!hasDatabaseConfigured()) {
    return "Static catalog";
  }
  const { db, client } = createDbClient();
  try {
    const [latestSync] = await db
      .select({ finishedAt: syncRuns.finishedAt })
      .from(syncRuns)
      .where(inArray(syncRuns.status, ["succeeded", "partial"]))
      .orderBy(desc(syncRuns.finishedAt), desc(syncRuns.id))
      .limit(1);
    if (latestSync?.finishedAt) {
      return `Updated ${latestSync.finishedAt.toISOString().slice(0, 10)}`;
    }
    const [latestPrice] = await db
      .select({ lastCheckedAt: prices.lastCheckedAt, effectiveFrom: prices.effectiveFrom })
      .from(prices)
      .where(isNull(prices.effectiveTo))
      .orderBy(desc(prices.lastCheckedAt), desc(prices.effectiveFrom))
      .limit(1);
    const ts = latestPrice?.lastCheckedAt ?? latestPrice?.effectiveFrom;
    if (ts) {
      return `Updated ${ts.toISOString().slice(0, 10)}`;
    }
    return "Database active";
  } catch (err) {
    logError("repository_fetch_last_updated_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    throw new DatabaseUnavailableError();
  } finally {
    await client.end();
  }
}

export async function getLastUpdatedLabel(): Promise<string> {
  if (!hasDatabaseConfigured()) {
    return "Static catalog";
  }
  try {
    return await withPublicCache(
      fetchLastUpdatedLabelFromDb,
      ["public-last-updated-v1"],
      [MODELS_PUBLIC_TAG],
    );
  } catch {
    return "Updated recently";
  }
}

async function withPublicCache<T>(
  fn: () => Promise<T>,
  keys: string[],
  tags: string[],
): Promise<T> {
  try {
    const cached = unstable_cache(fn, keys, { tags, revalidate: 3600 });
    return await cached();
  } catch (err) {
    if (err instanceof Error && err.message.includes("incrementalCache missing")) {
      return fn();
    }
    throw err;
  }
}

export async function getCompanies(): Promise<CompanyItem[]> {
  try {
    const result = await withPublicCache(
      fetchCompaniesFromDb,
      ["repository:companies"],
      [MODELS_PUBLIC_TAG],
    );
    if (hasDatabaseConfigured()) {
      lastGoodCompanies = { data: result, fetchedAt: Date.now() };
    }
    return result;
  } catch (err) {
    if (
      hasDatabaseConfigured() &&
      lastGoodCompanies &&
      Date.now() - lastGoodCompanies.fetchedAt < LAST_GOOD_TTL_MS
    ) {
      return lastGoodCompanies.data;
    }
    throw err;
  }
}

export async function getModels(): Promise<ModelItem[]> {
  try {
    const result = await withPublicCache(
      fetchModelsFromDb,
      ["repository:models"],
      [MODELS_PUBLIC_TAG],
    );
    if (hasDatabaseConfigured()) {
      lastGoodModels = { data: result, fetchedAt: Date.now() };
    }
    return result;
  } catch (err) {
    if (
      hasDatabaseConfigured() &&
      lastGoodModels &&
      Date.now() - lastGoodModels.fetchedAt < LAST_GOOD_TTL_MS
    ) {
      return lastGoodModels.data;
    }
    throw err;
  }
}

export async function getModel(slug: string): Promise<ModelItem | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const all = await getModels();
  return all.find((m) => m.slug === slug) ?? null;
}

export async function getMergedModelRedirect(slug: string): Promise<string | null> {
  if (!/^[a-z0-9-]+$/.test(slug) || !hasDatabaseConfigured()) return null;
  const { db, client } = createDbClient();
  try {
    const [row] = await db
      .select({ status: models.status })
      .from(models)
      .where(eq(models.slug, slug))
      .limit(1);
    return mergedTargetSlug(row?.status);
  } catch (err) {
    logError("repository_merged_redirect_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  } finally {
    await client.end();
  }
}

export async function getModelsByCompany(companySlug: string): Promise<ModelItem[]> {
  if (!/^[a-z0-9-]+$/.test(companySlug)) return [];
  const all = await getModels();
  return all.filter((m) => m.companySlug === companySlug);
}

export async function fetchModelPriceHistoryFromDb(
  slug: string,
): Promise<ModelPriceHistoryPoint[]> {
  if (!hasDatabaseConfigured()) {
    const m = FALLBACK_MODEL_META.get(slug);
    if (!m) return [];
    return [
      {
        id: 1,
        effectiveFrom: m.priceCheckedAt ?? m.releasedAt,
        effectiveTo: null,
        inputPerMtok: m.inputPerMtok,
        outputPerMtok: m.outputPerMtok,
        cachedInputPerMtok: m.cachedInputPerMtok,
        blendedPerMtok: computeBlendedPrice(m.inputPerMtok, m.outputPerMtok),
        sourceUrl: m.priceSourceUrl,
        sourcePublisher: m.priceSourcePublisher ?? null,
      },
    ];
  }

  const { db, client } = createDbClient();
  try {
    // Single INNER JOIN avoids 2-step round-trip during SSG builds
    const rows = await db
      .select({
        id: prices.id,
        inputPerMtok: prices.inputPerMtok,
        outputPerMtok: prices.outputPerMtok,
        cachedInputPerMtok: prices.cachedInputPerMtok,
        effectiveFrom: prices.effectiveFrom,
        effectiveTo: prices.effectiveTo,
        lastCheckedAt: prices.lastCheckedAt,
        sourceUrl: sources.url,
        sourcePublisher: sources.publisher,
      })
      .from(prices)
      .innerJoin(models, eq(prices.modelId, models.id))
      .innerJoin(sources, eq(prices.sourceId, sources.id))
      .where(eq(models.slug, slug))
      .orderBy(asc(prices.effectiveFrom));

    return rows.map((r) => {
      const inp = parseFiniteNonNegative(r.inputPerMtok);
      const out = parseFiniteNonNegative(r.outputPerMtok);
      const cached = parseFiniteNonNegative(r.cachedInputPerMtok);
      return {
        id: r.id,
        effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10),
        effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().slice(0, 10) : null,
        lastCheckedAt: r.lastCheckedAt ? r.lastCheckedAt.toISOString().slice(0, 10) : null,
        inputPerMtok: inp,
        outputPerMtok: out,
        cachedInputPerMtok: cached,
        blendedPerMtok: computeBlendedPrice(inp, out),
        sourceUrl: r.sourceUrl,
        sourcePublisher: r.sourcePublisher,
      };
    });
  } catch (err) {
    logError("repository_fetch_price_history_failed", {
      slug,
      message: err instanceof Error ? err.message : String(err),
    });
    throw new DatabaseUnavailableError();
  } finally {
    await client.end();
  }
}

export async function getModelPriceHistory(slug: string): Promise<ModelPriceHistoryPoint[]> {
  if (!/^[a-z0-9-]+$/.test(slug)) return [];
  const existing = await getModel(slug);
  if (!existing) return [];
  return withPublicCache(
    () => fetchModelPriceHistoryFromDb(slug),
    [`repository:price-history:${slug}`],
    [modelTag(slug)],
  );
}
