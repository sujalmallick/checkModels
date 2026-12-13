import { createHash } from "node:crypto";
import { COMPANIES, LAST_UPDATED_LABEL, MODELS } from "@/lib/data/models";
import type { CompanyItem, ModelItem } from "@/lib/data/types";
import { computeBlendedPrice } from "@/lib/pricing";

export const PUBLIC_CACHE_CONTROL = "public, s-maxage=3600, stale-while-revalidate=86400";

export function buildPublicModelsPayload(filters?: {
  company?: string | null;
  openWeightsOnly?: boolean;
  models?: ModelItem[];
  companies?: CompanyItem[];
}) {
  let filtered = filters?.models ?? MODELS;
  const companyList = filters?.companies ?? COMPANIES;
  if (filters?.company) {
    const c = filters.company.trim().toLowerCase();
    filtered = filtered.filter((m) => m.companySlug === c);
  }
  if (filters?.openWeightsOnly) {
    filtered = filtered.filter((m) => m.openWeights);
  }

  return {
    version: "v1",
    updatedLabel: LAST_UPDATED_LABEL,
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
