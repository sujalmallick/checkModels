export type QuerySortBy = "cheapest" | "fastest" | "context" | null;
export type QueryCapability = "reasoning" | null;

export interface ParsedQuery {
  raw: string;
  textTerms: string;
  openWeights: boolean | null;
  maxOutputPrice: number | null;
  minContextTokens: number | null;
  modality: string | null;
  sortBy: QuerySortBy;
  capability: QueryCapability;
  activeDescriptions: string[];
}

const MAX_QUERY_LENGTH = 120;

export function parseQuery(raw: string): ParsedQuery {
  const capped = raw.slice(0, MAX_QUERY_LENGTH);
  let working = capped.trim();
  const activeDescriptions: string[] = [];

  let openWeights: boolean | null = null;
  const openWeightsRegex = /\bopen[\s-]?weights?\b/gi;
  const apiOnlyRegex = /\b(?:api[\s-]?only|closed[\s-]?weights?)\b/gi;
  if (openWeightsRegex.test(working)) {
    openWeights = true;
    activeDescriptions.push("Open weights");
    working = working.replace(openWeightsRegex, " ");
  } else if (apiOnlyRegex.test(working)) {
    openWeights = false;
    activeDescriptions.push("API only");
    working = working.replace(apiOnlyRegex, " ");
  }

  let maxOutputPrice: number | null = null;
  const priceMatch =
    working.match(
      /(?:\b(?:under|below)|<=?)\s*\$?(\d+(?:\.\d+)?)(?:\s*(?:\/|\bper\b)\s*1m)?(?:\s+tokens?)?\b/i,
    ) ??
    working.match(
      /\$(\d+(?:\.\d+)?)(?:\s*(?:\/|\bper\b)\s*1m)?(?:\s+tokens?)?\s*(?:or\s+less|max)\b/i,
    );
  if (priceMatch && priceMatch[1]) {
    const parsed = Number.parseFloat(priceMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 0) {
      maxOutputPrice = parsed;
      activeDescriptions.push(`Blended <= $${parsed}/1M`);
      working = working.replace(priceMatch[0], " ");
    }
  }

  let minContextTokens: number | null = null;
  const contextMatch = working.match(/(?<![/$])(?:\b)(\d+(?:\.\d+)?)\s*(k|m)\b/i);
  if (contextMatch && contextMatch[1] && contextMatch[2]) {
    const matchIndex = contextMatch.index ?? 0;
    const prefix = working.slice(0, matchIndex);
    const isPerTokenPrice = /\bper\s*$/i.test(prefix) || /[/$]\s*$/i.test(prefix);
    const isUpperBoundContext = /(?:\b(?:under|below)|<=?)\s*$/i.test(prefix);
    if (!isPerTokenPrice && !isUpperBoundContext) {
      const num = Number.parseFloat(contextMatch[1]);
      const unit = contextMatch[2].toLowerCase();
      const tokens = unit === "m" ? Math.round(num * 1_000_000) : Math.round(num * 1_000);
      if (Number.isFinite(tokens) && tokens > 0) {
        minContextTokens = tokens;
        activeDescriptions.push(`Context >= ${num}${unit.toUpperCase()}`);
        working = working.replace(contextMatch[0], " ");
      }
    }
  }

  let modality: string | null = null;
  const modalityMatch = working.match(/\b(vision|image|audio|video)\b/i);
  if (modalityMatch && modalityMatch[1]) {
    const m = modalityMatch[1].toLowerCase();
    modality = m === "vision" ? "image" : m;
    activeDescriptions.push(`Input: ${modality}`);
    working = working.replace(modalityMatch[0], " ");
  }

  let capability: QueryCapability = null;
  const reasoningRegex = /\b(?:reasoning|thinking)\b/gi;
  if (reasoningRegex.test(working)) {
    capability = "reasoning";
    activeDescriptions.push("Reasoning");
    working = working.replace(reasoningRegex, " ");
  }

  let sortBy: QuerySortBy = null;
  const cheapestRegex = /\b(?:cheapest|lowest\s+price|budget)\b/gi;
  const fastestRegex = /\b(?:fastest|lowest\s+latency)\b/gi;
  const largestCtxRegex = /\b(?:longest\s+context|largest\s+context)\b/gi;
  if (cheapestRegex.test(working)) {
    sortBy = "cheapest";
    activeDescriptions.push("Sort: Cheapest");
    working = working.replace(cheapestRegex, " ");
  } else if (fastestRegex.test(working)) {
    sortBy = "fastest";
    activeDescriptions.push("Sort: Fastest");
    working = working.replace(fastestRegex, " ");
  } else if (largestCtxRegex.test(working)) {
    sortBy = "context";
    activeDescriptions.push("Sort: Largest context");
    working = working.replace(largestCtxRegex, " ");
  }

  const textTerms = working.replace(/\s+/g, " ").trim();

  return {
    raw: capped,
    textTerms,
    openWeights,
    maxOutputPrice,
    minContextTokens,
    modality,
    sortBy,
    capability,
    activeDescriptions,
  };
}
