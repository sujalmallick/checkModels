import { unstable_cache } from "next/cache";
import { asc, eq, isNull } from "drizzle-orm";
import { COMPANIES, MODELS } from "@/lib/data/models";
import type { CompanyItem, CompanySlug, ModelItem } from "@/lib/data/types";
import { createDbClient } from "@/lib/db";
import { companies, models, prices, scores, benchmarks, sources } from "@/lib/db/schema";
import { MODELS_PUBLIC_TAG, companyTag, modelTag } from "@/lib/cache/tags";

const FALLBACK_COMPANY_META = new Map(COMPANIES.map((c) => [c.slug, c]));
const FALLBACK_MODEL_META = new Map(MODELS.map((m) => [m.slug, m]));

function hasDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL;
  return Boolean(url && !url.includes("replace-with"));
}

async function fetchCompaniesFromDb(): Promise<CompanyItem[]> {
  if (!hasDatabaseConfigured()) {
    return COMPANIES;
  }

  const { db, client } = createDbClient();
  try {
    const rows = await db.select().from(companies).orderBy(asc(companies.sortOrder));
    if (rows.length === 0) {
      return COMPANIES;
    }

    return rows.map((row) => {
      const slug = row.slug as CompanySlug;
      const meta = FALLBACK_COMPANY_META.get(slug);
      return {
        slug,
        name: row.name,
        website: row.website ?? meta?.website ?? "https://checkmodels.dev",
        blurb: row.blurb ?? meta?.blurb ?? "",
        guide: meta?.guide ?? "",
        accentColor: meta?.accentColor ?? "#141414",
        surfaceBg: meta?.surfaceBg ?? "#f4f1ea",
        surfaceInk: meta?.surfaceInk ?? "#141414",
        sortOrder: row.sortOrder,
      };
    });
  } finally {
    await client.end();
  }
}

async function fetchModelsFromDb(): Promise<ModelItem[]> {
  if (!hasDatabaseConfigured()) {
    return MODELS;
  }

  const { db, client } = createDbClient();
  try {
    const modelRows = await db.select().from(models);
    if (modelRows.length === 0) {
      return MODELS;
    }

    const companyRows = await db.select().from(companies);
    const companyById = new Map(companyRows.map((c) => [c.id, c]));

    const activePrices = await db
      .select({
        modelId: prices.modelId,
        inputPerMtok: prices.inputPerMtok,
        outputPerMtok: prices.outputPerMtok,
        cachedInputPerMtok: prices.cachedInputPerMtok,
        effectiveFrom: prices.effectiveFrom,
        sourceUrl: sources.url,
      })
      .from(prices)
      .innerJoin(sources, eq(prices.sourceId, sources.id))
      .where(isNull(prices.effectiveTo));

    const priceByModelId = new Map(activePrices.map((p) => [p.modelId, p]));

    const scoreRows = await db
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
      .innerJoin(sources, eq(scores.sourceId, sources.id));

    const scoresByModelId = new Map<number, ModelItem["scores"]>();
    for (const s of scoreRows) {
      const list = scoresByModelId.get(s.modelId) ?? [];
      list.push({
        benchmarkSlug: s.benchmarkSlug,
        benchmarkName: s.benchmarkName,
        publisher: s.publisher,
        kind: s.kind,
        valueText: s.valueText ?? (s.valueNum ? String(s.valueNum) : "—"),
        valueNum: s.valueNum ? Number(s.valueNum) : null,
        unit: s.unit,
        measuredAt: s.measuredAt.toISOString().slice(0, 10),
        sourceUrl: s.sourceUrl,
        glossaryNote: s.description ?? "",
      });
      scoresByModelId.set(s.modelId, list);
    }

    return modelRows.map((row) => {
      const comp = companyById.get(row.companyId);
      const compSlug = (comp?.slug ?? "openai") as CompanySlug;
      const compMeta = FALLBACK_COMPANY_META.get(compSlug);
      const modelMeta = FALLBACK_MODEL_META.get(row.slug);
      const price = priceByModelId.get(row.id);

      return {
        slug: row.slug,
        companySlug: compSlug,
        companyName: comp?.name ?? compMeta?.name ?? compSlug,
        name: row.name,
        family: row.family ?? row.name,
        apiId: row.apiId,
        tier: row.tier ?? "General",
        modalitiesIn: row.modalitiesIn,
        modalitiesOut: row.modalitiesOut,
        contextTokens: row.contextTokens,
        maxOutputTokens: row.maxOutputTokens,
        openWeights: row.openWeights,
        license: row.license,
        parameterCountB: modelMeta?.parameterCountB ?? null,
        releasedAt: row.releasedAt ? row.releasedAt.toISOString().slice(0, 10) : "—",
        bestFor: row.bestFor ?? "",
        description: row.description ?? "",
        inputPerMtok: price?.inputPerMtok ? Number(price.inputPerMtok) : null,
        outputPerMtok: price?.outputPerMtok ? Number(price.outputPerMtok) : null,
        cachedInputPerMtok: price?.cachedInputPerMtok ? Number(price.cachedInputPerMtok) : null,
        intelligenceIndex: modelMeta?.intelligenceIndex ?? null,
        intelligenceIndexName: modelMeta?.intelligenceIndexName ?? null,
        intelligenceIndexDate: modelMeta?.intelligenceIndexDate ?? null,
        priceSourceUrl: price?.sourceUrl ?? modelMeta?.priceSourceUrl ?? "https://checkmodels.dev",
        priceCheckedAt: price
          ? price.effectiveFrom.toISOString().slice(0, 10)
          : (modelMeta?.priceCheckedAt ?? "—"),
        providerDocsUrl: modelMeta?.providerDocsUrl ?? comp?.website ?? "https://checkmodels.dev",
        cardBg: modelMeta?.cardBg ?? compMeta?.surfaceBg ?? "#f4f1ea",
        cardSpine: modelMeta?.cardSpine ?? compMeta?.accentColor ?? "#141414",
        cardInk: modelMeta?.cardInk ?? compMeta?.surfaceInk ?? "#141414",
        baseTiltDeg: modelMeta?.baseTiltDeg ?? 0,
        scores: scoresByModelId.get(row.id) ?? [],
      };
    });
  } finally {
    await client.end();
  }
}

export const getCompanies = unstable_cache(fetchCompaniesFromDb, ["repository:companies"], {
  tags: [MODELS_PUBLIC_TAG],
  revalidate: 3600,
});

export const getModels = unstable_cache(fetchModelsFromDb, ["repository:models"], {
  tags: [MODELS_PUBLIC_TAG],
  revalidate: 3600,
});

export async function getModel(slug: string): Promise<ModelItem | null> {
  const cachedBySlug = unstable_cache(
    async () => {
      const all = await fetchModelsFromDb();
      return all.find((m) => m.slug === slug) ?? null;
    },
    [`repository:model:${slug}`],
    {
      tags: [MODELS_PUBLIC_TAG, modelTag(slug)],
      revalidate: 3600,
    },
  );
  return cachedBySlug();
}

export async function getModelsByCompany(companySlug: string): Promise<ModelItem[]> {
  const cachedByCompany = unstable_cache(
    async () => {
      const all = await fetchModelsFromDb();
      return all.filter((m) => m.companySlug === companySlug);
    },
    [`repository:company:${companySlug}`],
    {
      tags: [MODELS_PUBLIC_TAG, companyTag(companySlug)],
      revalidate: 3600,
    },
  );
  return cachedByCompany();
}
