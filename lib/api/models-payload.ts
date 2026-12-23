import { createHash } from "node:crypto";
import { COMPANIES, LAST_UPDATED_LABEL, MODELS } from "@/lib/data/models";
import type { CompanyItem, ModelItem } from "@/lib/data/types";
import { computeBlendedPrice } from "@/lib/pricing";
import { filterAndSortModels } from "@/lib/query/filter-models";

export const PUBLIC_CACHE_CONTROL = "public, s-maxage=3600, stale-while-revalidate=86400";

export function buildPublicModelsPayload(filters?: {
  company?: string | null;
  openWeightsOnly?: boolean;
  openWeights?: boolean;
  q?: string | null;
  maxOutputPrice?: number | null;
  minContextTokens?: number | null;
  sort?: "default" | "cheapest" | "context";
  models?: ModelItem[];
  companies?: CompanyItem[];
  updatedLabel?: string;
}) {
  const baseModels = filters?.models ?? MODELS;
  const companyList = filters?.companies ?? COMPANIES;
  const newestCheckedAt = baseModels.reduce<string | null>((latest, model) => {
    if (!model.priceCheckedAt) return latest;
    return !latest || model.priceCheckedAt > latest ? model.priceCheckedAt : latest;
  }, null);
  const resolvedUpdatedLabel =
    filters?.updatedLabel && filters.updatedLabel !== "Database active"
      ? filters.updatedLabel
      : newestCheckedAt
        ? `Updated ${newestCheckedAt}`
        : (filters?.updatedLabel ?? LAST_UPDATED_LABEL);
  const hasAnyFilter =
    Boolean(filters?.company) ||
    Boolean(filters?.openWeightsOnly) ||
    filters?.openWeights !== undefined ||
    Boolean(filters?.q) ||
    filters?.maxOutputPrice != null ||
    filters?.minContextTokens != null ||
    (filters?.sort && filters.sort !== "default");

  let filtered = hasAnyFilter
    ? filterAndSortModels(baseModels, {
        company: filters?.company ?? null,
        openWeightsOnly: filters?.openWeightsOnly,
        rawQuery: filters?.q ?? "",
        maxOutputPrice: filters?.maxOutputPrice ?? null,
        minContextTokens: filters?.minContextTokens ?? null,
        sort: filters?.sort ?? "default",
        allowAaMetrics: false,
      })
    : baseModels;

  if (filters?.openWeights === false) {
    filtered = filtered.filter((m) => !m.openWeights);
  }

  return {
    version: "v1",
    updatedLabel: resolvedUpdatedLabel,
    count: filtered.length,
    companies: companyList.map((c) => ({
      slug: c.slug,
      name: c.name,
      website: c.website,
      blurb: c.blurb,
    })),
    models: filtered.map((m) => ({
      slug: m.slug,
      companySlug: m.companySlug,
      companyName: m.companyName,
      name: m.name,
      family: m.family,
      apiId: m.apiId,
      tier: m.tier,
      modalitiesIn: m.modalitiesIn,
      modalitiesOut: m.modalitiesOut,
      contextTokens: m.contextTokens,
      maxOutputTokens: m.maxOutputTokens,
      openWeights: m.openWeights,
      license: m.license,
      parameterCountB: m.parameterCountB,
      releasedAt: m.releasedAt,
      status: m.status ?? "active",
      bestFor: m.bestFor,
      pricing: {
        inputPerMtok: m.inputPerMtok,
        outputPerMtok: m.outputPerMtok,
        cachedInputPerMtok: m.cachedInputPerMtok,
        blendedPerMtok: computeBlendedPrice(m.inputPerMtok, m.outputPerMtok),
        sourceUrl: m.priceSourceUrl,
        checkedAt: m.priceCheckedAt,
      },
      scores: m.scores
        .filter(
          (s) =>
            s.benchmarkSlug !== "aa-intelligence-index" &&
            !s.benchmarkSlug.startsWith("aa-") &&
            !s.publisher.toLowerCase().includes("artificial analysis"),
        )
        .map((s) => ({
          benchmarkSlug: s.benchmarkSlug,
          benchmarkName: s.benchmarkName,
          kind: s.kind,
          valueText: s.valueText,
          valueNum: s.valueNum,
          unit: s.unit,
          measuredAt: s.measuredAt,
          sourceUrl: s.sourceUrl,
        })),
    })),
  };
}

export function computeEtag(body: string): string {
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
  return `"${hash}"`;
}
