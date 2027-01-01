import type { ChartPoint } from "@/lib/data/explore-fixture";
import type { CompanySlug } from "@/lib/data/types";
import { parseQuery } from "@/lib/query";

export type OpenWeightsFilter = "any" | "open" | "closed";
export type ReleasedWithinFilter = "all" | "30d" | "90d" | "180d" | "365d";

export interface ExploreFilterState {
  companies: CompanySlug[];
  openWeights: OpenWeightsFilter;
  inputTypes: string[];
  maxPrice: number | null;
  minScore: number | null;
  minContext: number | null;
  releasedWithin: ReleasedWithinFilter;
  hasScore: boolean;
  search: string;
}

export const VALID_COMPANIES = new Set<CompanySlug>([
  "openai",
  "anthropic",
  "google",
  "deepseek",
  "meta",
  "mistral",
  "xai",
  "cohere",
  "qwen",
  "alibaba-qwen",
  "perplexity",
  "moonshot",
  "z-ai",
  "minimax",
  "microsoft",
  "amazon",
  "nvidia",
  "tencent",
  "xiaomi",
  "thinkingmachines",
  "liquid",
  "reflection",
  "openbmb",
  "inclusionai",
  "ai2",
  "swiss-ai",
  "river",
  "stepfun",
  "baidu",
  "upstage",
  "bytedance-seed",
  "prime-intellect",
  "sakana",
  "ibm-granite",
]);

const VALID_INPUT_TYPES = new Set(["text", "image", "audio", "video"]);
const VALID_RELEASED_WITHIN = new Set<ReleasedWithinFilter>(["all", "30d", "90d", "180d", "365d"]);

export const DEFAULT_EXPLORE_FILTER_STATE: ExploreFilterState = {
  companies: [],
  openWeights: "any",
  inputTypes: [],
  maxPrice: null,
  minScore: null,
  minContext: null,
  releasedWithin: "all",
  hasScore: false,
  search: "",
};

function parseNullableNumber(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function parseFilterStateFromSearchParams(params: URLSearchParams): ExploreFilterState {
  const companiesRaw = params.get("companies") ?? "";
  const companies = companiesRaw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is CompanySlug => VALID_COMPANIES.has(s as CompanySlug));

  const openRaw = params.get("open");
  const openWeights: OpenWeightsFilter =
    openRaw === "open" || openRaw === "closed" ? openRaw : "any";

  const inputsRaw = params.get("inputs") ?? "";
  const inputTypes = inputsRaw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => VALID_INPUT_TYPES.has(s));

  const maxPrice = parseNullableNumber(params.get("maxPrice"));
  const minScore = parseNullableNumber(params.get("minScore"));
  const minContext = parseNullableNumber(params.get("minContext"));

  const releasedRaw = params.get("released") as ReleasedWithinFilter | null;
  const releasedWithin: ReleasedWithinFilter =
    releasedRaw && VALID_RELEASED_WITHIN.has(releasedRaw) ? releasedRaw : "all";

  const hasScore = params.get("scored") === "1";
  const search = (params.get("q") ?? "").slice(0, 120);

  return {
    companies: Array.from(new Set(companies)),
    openWeights,
    inputTypes: Array.from(new Set(inputTypes)),
    maxPrice,
    minScore,
    minContext,
    releasedWithin,
    hasScore,
    search,
  };
}

export function serializeFilterStateToSearchParams(
  state: ExploreFilterState,
  existing?: URLSearchParams,
): URLSearchParams {
  const params = new URLSearchParams(existing ? existing.toString() : undefined);
  const keys = [
    "companies",
    "open",
    "inputs",
    "maxPrice",
    "minScore",
    "minContext",
    "released",
    "scored",
    "q",
  ];
  for (const key of keys) params.delete(key);

  if (state.companies.length > 0) params.set("companies", state.companies.join(","));
  if (state.openWeights !== "any") params.set("open", state.openWeights);
  if (state.inputTypes.length > 0) params.set("inputs", state.inputTypes.join(","));
  if (state.maxPrice !== null) params.set("maxPrice", String(state.maxPrice));
  if (state.minScore !== null) params.set("minScore", String(state.minScore));
  if (state.minContext !== null) params.set("minContext", String(state.minContext));
  if (state.releasedWithin !== "all") params.set("released", state.releasedWithin);
  if (state.hasScore) params.set("scored", "1");
  if (state.search.trim().length > 0) params.set("q", state.search.trim().slice(0, 120));

  return params;
}

/**
 * Stores the SearchBox query string in ExploreFilterState without mutating or
 * clobbering manual ExploreFilterBar fields. `filterChartPoints()` evaluates
 * structured `parseQuery(state.search)` tokens alongside manual filters.
 */
export function applySearchQueryToFilterState(
  prev: ExploreFilterState,
  rawQuery: string,
): ExploreFilterState {
  return {
    ...prev,
    search: rawQuery,
  };
}

export function clearExploreFilters(): ExploreFilterState {
  return { ...DEFAULT_EXPLORE_FILTER_STATE };
}

export function hasActiveFilters(state: ExploreFilterState): boolean {
  return (
    state.companies.length > 0 ||
    state.openWeights !== "any" ||
    state.inputTypes.length > 0 ||
    state.maxPrice !== null ||
    state.minScore !== null ||
    state.minContext !== null ||
    state.releasedWithin !== "all" ||
    state.hasScore ||
    state.search.trim().length > 0
  );
}

const DAYS_BY_WINDOW: Record<Exclude<ReleasedWithinFilter, "all">, number> = {
  "30d": 30,
  "90d": 90,
  "180d": 180,
  "365d": 365,
};

export function filterChartPoints(
  points: ChartPoint[],
  state: ExploreFilterState,
  referenceDate: Date = new Date(),
): ChartPoint[] {
  const parsedSearch = parseQuery(state.search);
  const terms = parsedSearch.textTerms
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  const effectiveOpenWeights: OpenWeightsFilter =
    parsedSearch.openWeights === true
      ? "open"
      : parsedSearch.openWeights === false
        ? "closed"
        : state.openWeights;
  const effectiveMinContext =
    state.minContext !== null ? state.minContext : parsedSearch.minContextTokens;
  const effectiveInputs =
    parsedSearch.modality && !state.inputTypes.includes(parsedSearch.modality)
      ? [...state.inputTypes, parsedSearch.modality]
      : state.inputTypes;

  const cutoffMs =
    state.releasedWithin === "all"
      ? null
      : referenceDate.getTime() - DAYS_BY_WINDOW[state.releasedWithin] * 86_400_000;

  return points.filter((p) => {
    if (state.companies.length > 0 && !state.companies.includes(p.companySlug)) {
      return false;
    }

    if (effectiveOpenWeights === "open" && !p.openWeights) return false;
    if (effectiveOpenWeights === "closed" && p.openWeights) return false;

    if (effectiveInputs.length > 0) {
      const normalizedIn = new Set(p.modalitiesIn.map((m) => m.trim().toLowerCase()));
      if (!effectiveInputs.every((mod) => normalizedIn.has(mod.trim().toLowerCase()))) {
        return false;
      }
    }

    // SearchBox "under $X" aligns to 3:1 blended price (matching Explore maxPrice & ListView "Cheapest" sort).
    if (parsedSearch.maxOutputPrice !== null) {
      if (
        p.blendedPerMtok === null ||
        !Number.isFinite(p.blendedPerMtok) ||
        p.blendedPerMtok > parsedSearch.maxOutputPrice ||
        (p.outputPerMtok !== null && !Number.isFinite(p.outputPerMtok)) ||
        (p.inputPerMtok !== null && !Number.isFinite(p.inputPerMtok))
      ) {
        return false;
      }
    }
    if (state.maxPrice !== null) {
      if (
        p.blendedPerMtok === null ||
        !Number.isFinite(p.blendedPerMtok) ||
        p.blendedPerMtok > state.maxPrice
      ) {
        return false;
      }
    }

    if (state.minScore !== null) {
      if (
        p.intelligenceIndex === null ||
        !Number.isFinite(p.intelligenceIndex) ||
        p.intelligenceIndex < state.minScore
      ) {
        return false;
      }
    }

    if (effectiveMinContext !== null) {
      if (
        p.contextTokens === null ||
        !Number.isFinite(p.contextTokens) ||
        p.contextTokens < effectiveMinContext
      ) {
        return false;
      }
    }

    if (cutoffMs !== null) {
      const releasedMs = Date.parse(p.releasedAt);
      if (!Number.isFinite(releasedMs) || releasedMs < cutoffMs) return false;
    }

    if (state.hasScore && p.intelligenceIndex === null) {
      return false;
    }

    if (terms.length > 0) {
      const haystack = `${p.name} ${p.companyName} ${p.bestFor} ${p.slug}`.toLowerCase();
      if (!terms.every((t) => haystack.includes(t))) return false;
    }

    return true;
  });
}
