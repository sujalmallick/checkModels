import type { ModelItem } from "@/lib/data/types";
import { formatTokens } from "@/lib/pricing";

const REDUNDANT_OPEN_LICENSE_RE = /^open[\s-]*weights?$/i;

/**
 * Turns leftover Markdown links/emphasis from upstream descriptions into plain text.
 * Display-only: stored descriptions are left unchanged.
 */
export function stripMarkdownLinks(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1");
}

/**
 * Checks whether a URL's parsed hostname is actually openrouter.ai (avoiding
 * substring spoofing like https://evil.example/?ref=openrouter.ai).
 */
export function isOpenRouterSourceUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "openrouter.ai" || host.endsWith(".openrouter.ai");
  } catch {
    return false;
  }
}

/**
 * Strips verbose benchmark glossaryNote prose when passing ModelItem arrays
 * across Server → Client boundaries.
 */
export function slimModelsForClient(models: ModelItem[]): ModelItem[] {
  return models.map((m) => ({
    ...m,
    scores: m.scores.map((s) => (s.glossaryNote ? { ...s, glossaryNote: "" } : s)),
  }));
}

/**
 * Returns the short unified access badge label ("Open weights" | "Closed").
 */
export function formatAccessBadge(openWeights: boolean): "Open weights" | "Closed" {
  return openWeights ? "Open weights" : "Closed";
}

/**
 * Formats model hosting/license without repeating "Open weights (Open weights)".
 */
export function formatAccessLabel(
  openWeights: boolean,
  license: string | null | undefined,
  apiLabel = "API only",
): string {
  if (!openWeights) return apiLabel;
  const trimmed = license?.trim() ?? "";
  if (!trimmed || REDUNDANT_OPEN_LICENSE_RE.test(trimmed)) {
    return "Open weights";
  }
  return `Open weights (${trimmed})`;
}

/**
 * Validates that an external link uses http(s) before rendering an anchor href.
 */
export function getSafeExternalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Formats just the inline suffix used beside API IDs when a model has open weights.
 */
export function formatOpenWeightsInline(
  openWeights: boolean,
  license: string | null | undefined,
): string | null {
  if (!openWeights) return null;
  const trimmed = license?.trim() ?? "";
  if (!trimmed || REDUNDANT_OPEN_LICENSE_RE.test(trimmed)) {
    return "Open weights";
  }
  return `Open weights (${trimmed})`;
}

/**
 * Returns the curated `bestFor` text when present, or a concise, factual fallback
 * derived strictly from the model's real name, modalities, context, pricing, and weights.
 */
export function resolveBestFor(
  model: Pick<
    ModelItem,
    | "bestFor"
    | "name"
    | "modalitiesIn"
    | "modalitiesOut"
    | "contextTokens"
    | "outputPerMtok"
    | "openWeights"
  >,
): string {
  const curated = model.bestFor?.trim();
  if (curated) return curated;

  const nameLower = model.name.toLowerCase();
  const out = model.modalitiesOut ?? [];
  const inp = model.modalitiesIn ?? [];

  if (out.includes("video")) return "Video generation & editing";
  if (out.includes("audio") && !out.includes("text")) return "Audio & music generation";
  if (out.includes("image") && !out.includes("text")) return "Image generation & editing";
  if (/\b(?:code|coder|coding)\b/.test(nameLower)) return "Code generation & editing";
  if (/\bresearch\b/.test(nameLower)) return "Research & synthesis";
  if (/\bcyber\b/.test(nameLower)) {
    return model.contextTokens !== null &&
      Number.isFinite(model.contextTokens) &&
      model.contextTokens > 0
      ? `Security tasks · ${formatTokens(model.contextTokens)} context`
      : "Security & analysis tasks";
  }

  const tags: string[] = [];

  if (/\b(?:nano|mini|lite|flash|micro|haiku)\b/.test(nameLower)) {
    tags.push("Fast, low-cost");
  } else if (
    model.outputPerMtok !== null &&
    Number.isFinite(model.outputPerMtok) &&
    model.outputPerMtok >= 0 &&
    model.outputPerMtok <= 1
  ) {
    tags.push("Low-cost, high-volume");
  } else if (model.openWeights) {
    tags.push("Open-weights");
  }

  if (inp.includes("video")) {
    tags.push("video & multimodal");
  } else if (inp.includes("audio") && inp.includes("image")) {
    tags.push("multimodal");
  } else if (inp.includes("audio")) {
    tags.push("audio & text");
  } else if (inp.includes("image")) {
    tags.push("vision & text");
  } else {
    tags.push("text & chat");
  }

  let summary = tags.join(" ");
  summary = summary.charAt(0).toUpperCase() + summary.slice(1);

  if (
    model.contextTokens !== null &&
    Number.isFinite(model.contextTokens) &&
    model.contextTokens >= 500_000
  ) {
    return `${summary} · ${formatTokens(model.contextTokens)} context`;
  }
  return summary;
}
