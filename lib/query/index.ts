export interface ParsedQuery {
  raw: string;
  textTerms: string;
  openWeights: boolean | null;
  maxOutputPrice: number | null;
  minContextTokens: number | null;
  modality: string | null;
  activeDescriptions: string[];
}

export function parseQuery(raw: string): ParsedQuery {
  let working = raw.trim();
  const activeDescriptions: string[] = [];

  let openWeights: boolean | null = null;
  const openWeightsRegex = /\bopen[\s-]?weights?\b/gi;
  if (openWeightsRegex.test(working)) {
    openWeights = true;
    activeDescriptions.push("Open weights");
    working = working.replace(openWeightsRegex, " ");
  }

  let maxOutputPrice: number | null = null;
  const priceMatch =
    working.match(/\b(?:under|below|<=?)\s*\$?(\d+(?:\.\d+)?)\b/i) ??
    working.match(/\$(\d+(?:\.\d+)?)\s*(?:or\s+less|max)\b/i);
  if (priceMatch && priceMatch[1]) {
    const parsed = Number.parseFloat(priceMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 0) {
      maxOutputPrice = parsed;
      activeDescriptions.push(`Output <= $${parsed}/1M`);
      working = working.replace(priceMatch[0], " ");
    }
  }

  let minContextTokens: number | null = null;
  const contextMatch = working.match(/\b(\d+(?:\.\d+)?)\s*(k|m)\s*(?:context|ctx)?\b/i);
  if (contextMatch && contextMatch[1] && contextMatch[2]) {
    const num = Number.parseFloat(contextMatch[1]);
    const unit = contextMatch[2].toLowerCase();
    const tokens = unit === "m" ? Math.round(num * 1_000_000) : Math.round(num * 1_000);
    if (Number.isFinite(tokens) && tokens > 0) {
      minContextTokens = tokens;
      activeDescriptions.push(`Context >= ${num}${unit.toUpperCase()}`);
      working = working.replace(contextMatch[0], " ");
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

  const textTerms = working.replace(/\s+/g, " ").trim();

  return {
    raw,
    textTerms,
    openWeights,
    maxOutputPrice,
    minContextTokens,
    modality,
    activeDescriptions,
  };
}
