import { createHash } from "node:crypto";
import { COMPANIES, LAST_UPDATED_LABEL, MODELS } from "@/lib/data/models";
import type { CompanyItem, ModelItem } from "@/lib/data/types";
import { computeBlendedPrice } from "@/lib/pricing";
import { filterAndSortModels } from "@/lib/query/filter-models";

export const PUBLIC_CACHE_CONTROL = "public, s-maxage=600, stale-while-revalidate=3600";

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
        sourceUrl: toSafeHttpsUrl(m.priceSourceUrl),
        checkedAt: m.priceCheckedAt,
      },
      scores: sanitizePublicScores(m.scores),
    })),
  };
}

function toSafeHttpsUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl) return "https://checkmodels.dev";
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" ? parsed.toString() : "https://checkmodels.dev";
  } catch {
    return "https://checkmodels.dev";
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

export function stripAaNoteSegments(valueText: string): string | null {
  const segments = valueText
    .split(/\s*·\s*/)
    .map((part) => part.trim())
    .filter(
      (part) =>
        part.length > 0 &&
        !/artificial\s+analysis|\baa\s+(intelligence|coding|agentic)\s+index\b/i.test(part),
    );
  return segments.length > 0 ? segments.join(" · ") : null;
}

export interface PublicScoreRecord {
  benchmarkSlug: string;
  benchmarkName: string;
  kind: "independent" | "lab";
  valueText: string;
  valueNum: number | null;
  unit: string | null;
  measuredAt: string;
  sourceUrl: string;
}

export function sanitizePublicScores(scores: ModelItem["scores"]): PublicScoreRecord[] {
  const out: PublicScoreRecord[] = [];
  for (const s of scores) {
    if (
      s.benchmarkSlug === "aa-intelligence-index" ||
      s.benchmarkSlug.startsWith("aa-") ||
      s.publisher.toLowerCase().includes("artificial analysis") ||
      isArtificialAnalysisUrl(s.sourceUrl)
    ) {
      continue;
    }

    let valueText: string | null = s.valueText;
    if (s.benchmarkSlug === "seed-reported-notes" && valueText) {
      valueText = stripAaNoteSegments(valueText);
      if (valueText === null && s.valueNum === null) {
        continue;
      }
    }

    out.push({
      benchmarkSlug: s.benchmarkSlug,
      benchmarkName: s.benchmarkName,
      kind: s.kind,
      valueText: valueText ?? "",
      valueNum: s.valueNum,
      unit: s.unit,
      measuredAt: s.measuredAt,
      sourceUrl: toSafeHttpsUrl(s.sourceUrl),
    });
  }
  return out;
}

export function computeEtag(body: string): string {
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
  return `"${hash}"`;
}
