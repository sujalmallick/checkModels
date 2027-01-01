/**
 * True when both token prices are finite, non-negative, and not the unpublished
 * `$0 / $0` pair used by some non-token products (for example per-song models).
 */
export function hasPublishedTokenPrice(
  inputPerMtok: number | null,
  outputPerMtok: number | null,
): boolean {
  if (
    inputPerMtok === null ||
    outputPerMtok === null ||
    !Number.isFinite(inputPerMtok) ||
    !Number.isFinite(outputPerMtok) ||
    inputPerMtok < 0 ||
    outputPerMtok < 0
  ) {
    return false;
  }
  return !(inputPerMtok === 0 && outputPerMtok === 0);
}

export function formatTokenPricePair(
  inputPerMtok: number | null,
  outputPerMtok: number | null,
): string {
  if (!hasPublishedTokenPrice(inputPerMtok, outputPerMtok)) return "— / —";
  return `${formatPrice(inputPerMtok)} / ${formatPrice(outputPerMtok)}`;
}

export function computeBlendedPrice(
  inputPerMtok: number | null,
  outputPerMtok: number | null,
): number | null {
  if (!hasPublishedTokenPrice(inputPerMtok, outputPerMtok)) {
    return null;
  }
  return (3 * inputPerMtok! + outputPerMtok!) / 4;
}

export function computeIntelligencePerDollar(
  intelligenceIndex: number | null,
  blendedPrice: number | null,
): number | null {
  if (
    intelligenceIndex === null ||
    blendedPrice === null ||
    !Number.isFinite(intelligenceIndex) ||
    !Number.isFinite(blendedPrice) ||
    intelligenceIndex < 0 ||
    blendedPrice <= 0
  ) {
    return null;
  }
  return intelligenceIndex / blendedPrice;
}

export function formatPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price) || price < 0) return "—";
  if (price === 0) return "$0";
  if (price < 0.01) return `$${price.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (price < 1) return `$${price.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (Number.isInteger(price)) return `$${price}`;
  return `$${price.toFixed(2)}`;
}

export function formatTokens(tokens: number | null): string {
  if (tokens === null || !Number.isFinite(tokens) || tokens < 0) return "—";
  if (tokens >= 999_500) {
    const m = Math.round((tokens / 1_000_000) * 10) / 10;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    const k = Math.round(tokens / 1_000);
    return `${k}K`;
  }
  return `${Math.round(tokens)}`;
}

export function outputPriceLogRatio(
  outputPerMtok: number | null,
  minPrice = 0.1,
  maxPrice = 100,
): number {
  if (
    outputPerMtok === null ||
    !Number.isFinite(outputPerMtok) ||
    outputPerMtok <= 0 ||
    !Number.isFinite(minPrice) ||
    !Number.isFinite(maxPrice) ||
    minPrice <= 0 ||
    maxPrice <= minPrice
  ) {
    return 0;
  }
  const clamped = Math.min(Math.max(outputPerMtok, minPrice), maxPrice);
  const minLog = Math.log10(minPrice);
  const maxLog = Math.log10(maxPrice);
  return (Math.log10(clamped) - minLog) / (maxLog - minLog);
}
