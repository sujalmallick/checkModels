import { computeBlendedPrice } from "@/lib/pricing";
import type { ModelItem } from "@/lib/data/types";
import { parseQuery, type ParsedQuery } from "@/lib/query";
import type { SearchProvider } from "@/lib/search";

export interface FilterModelsOptions {
  parsedQuery?: ParsedQuery;
  rawQuery?: string;
  company?: string | null;
  openWeightsOnly?: boolean;
  maxOutputPrice?: number | null;
  minContextTokens?: number | null;
  sort?: "default" | "cheapest" | "context" | "fastest";
  searchProvider?: SearchProvider | null;
  /**
   * Keep false on public JSON APIs so Artificial Analysis-derived speed metrics
   * never influence public endpoint ordering or responses.
   */
  allowAaMetrics?: boolean;
}

const REASONING_RE = /\b(?:reason(?:ing)?|think(?:ing)?|o3|o4|opus|r1|mai)\b/i;

function matchesTextTerms(model: ModelItem, terms: string[]): boolean {
  const haystack =
    `${model.name} ${model.apiId ?? ""} ${model.companyName} ${model.companySlug} ${model.bestFor} ${model.family}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function filterAndSortModels(
  models: ModelItem[],
  options: FilterModelsOptions = {},
): ModelItem[] {
  const parsed = options.parsedQuery ?? parseQuery(options.rawQuery ?? "");
  const allowAa = options.allowAaMetrics ?? true;
  let result = models;

  if (options.company) {
    const companySlug = options.company.trim().toLowerCase();
    result = result.filter((m) => m.companySlug === companySlug);
  }

  if (options.openWeightsOnly === true || parsed.openWeights === true) {
    result = result.filter((m) => m.openWeights);
  } else if (parsed.openWeights === false) {
    result = result.filter((m) => !m.openWeights);
  }

  const maxBlended = options.maxOutputPrice ?? parsed.maxOutputPrice;
  if (maxBlended !== null && maxBlended !== undefined && Number.isFinite(maxBlended)) {
    result = result.filter((m) => {
      const blended = computeBlendedPrice(m.inputPerMtok, m.outputPerMtok);
      return blended !== null && Number.isFinite(blended) && blended <= maxBlended;
    });
  }

  const minCtx = options.minContextTokens ?? parsed.minContextTokens;
  if (minCtx !== null && minCtx !== undefined && Number.isFinite(minCtx)) {
    result = result.filter(
      (m) =>
        m.contextTokens !== null && Number.isFinite(m.contextTokens) && m.contextTokens >= minCtx,
    );
  }

  if (parsed.modality !== null) {
    const mod = parsed.modality.trim().toLowerCase();
    result = result.filter((m) => m.modalitiesIn.some((x) => x.trim().toLowerCase() === mod));
  }

  if (parsed.capability === "reasoning") {
    result = result.filter(
      (m) =>
        m.family === "reasoning" ||
        REASONING_RE.test(m.name) ||
        REASONING_RE.test(m.tier) ||
        REASONING_RE.test(m.bestFor) ||
        REASONING_RE.test(m.description),
    );
  }

  if (parsed.textTerms) {
    if (options.searchProvider) {
      const hits = options.searchProvider.search(parsed.textTerms);
      const hitOrder = new Map(hits.map((h, i) => [h.slug, i]));
      result = result
        .filter((m) => hitOrder.has(m.slug))
        .sort((a, b) => (hitOrder.get(a.slug) ?? 999) - (hitOrder.get(b.slug) ?? 999));
    } else {
      const terms = parsed.textTerms
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean);
      if (terms.length > 0) {
        result = result.filter((m) => matchesTextTerms(m, terms));
      }
    }
  }

  const effectiveSort = options.sort && options.sort !== "default" ? options.sort : parsed.sortBy;

  if (effectiveSort === "cheapest") {
    result = [...result].sort((a, b) => {
      const aPrice = computeBlendedPrice(a.inputPerMtok, a.outputPerMtok);
      const bPrice = computeBlendedPrice(b.inputPerMtok, b.outputPerMtok);
      if (aPrice === null && bPrice === null) return 0;
      if (aPrice === null) return 1;
      if (bPrice === null) return -1;
      return aPrice - bPrice;
    });
  } else if (effectiveSort === "fastest" && allowAa) {
    result = [...result].sort((a, b) => {
      const aSpeed =
        typeof a.speedTokensPerSec === "number" && Number.isFinite(a.speedTokensPerSec)
          ? a.speedTokensPerSec
          : null;
      const bSpeed =
        typeof b.speedTokensPerSec === "number" && Number.isFinite(b.speedTokensPerSec)
          ? b.speedTokensPerSec
          : null;
      if (aSpeed === null && bSpeed === null) return 0;
      if (aSpeed === null) return 1;
      if (bSpeed === null) return -1;
      return bSpeed - aSpeed;
    });
  } else if (effectiveSort === "context") {
    result = [...result].sort((a, b) => {
      const aCtx =
        typeof a.contextTokens === "number" && Number.isFinite(a.contextTokens)
          ? a.contextTokens
          : null;
      const bCtx =
        typeof b.contextTokens === "number" && Number.isFinite(b.contextTokens)
          ? b.contextTokens
          : null;
      if (aCtx === null && bCtx === null) return 0;
      if (aCtx === null) return 1;
      if (bCtx === null) return -1;
      return bCtx - aCtx;
    });
  }

  return result;
}
