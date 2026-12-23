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

const REASONING_RE = /reason|think|o3|o4|opus|r1|mai/i;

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

  const maxOut = options.maxOutputPrice ?? parsed.maxOutputPrice;
  if (maxOut !== null && maxOut !== undefined) {
    result = result.filter((m) => m.outputPerMtok !== null && m.outputPerMtok <= maxOut);
  }

  const minCtx = options.minContextTokens ?? parsed.minContextTokens;
  if (minCtx !== null && minCtx !== undefined) {
    result = result.filter((m) => m.contextTokens !== null && m.contextTokens >= minCtx);
  }

  if (parsed.modality !== null) {
    const mod = parsed.modality;
    result = result.filter((m) => m.modalitiesIn.includes(mod));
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

  const effectiveSort =
    options.sort && options.sort !== "default" ? options.sort : parsed.sortBy;

  if (effectiveSort === "cheapest") {
    const blended = (m: ModelItem) =>
      m.inputPerMtok !== null && m.outputPerMtok !== null
        ? (3 * m.inputPerMtok + m.outputPerMtok) / 4
        : Number.POSITIVE_INFINITY;
    result = [...result].sort((a, b) => blended(a) - blended(b));
  } else if (effectiveSort === "fastest" && allowAa) {
    result = [...result].sort(
      (a, b) => (b.speedTokensPerSec ?? -1) - (a.speedTokensPerSec ?? -1),
    );
  } else if (effectiveSort === "context") {
    result = [...result].sort((a, b) => (b.contextTokens ?? -1) - (a.contextTokens ?? -1));
  }

  return result;
}
