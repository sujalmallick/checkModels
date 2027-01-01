import type { ModelItem } from "@/lib/data/types";
import { resolveOllamaEntry, sanitizeModelId } from "@/lib/ollama";
import { hasPublishedTokenPrice } from "@/lib/pricing";

export type WorkloadPresetId = "chat" | "coding" | "bulk";

export interface WorkloadParams {
  inputTokensPerReq: number;
  outputTokensPerReq: number;
  requestsPerDay: number;
  cacheHitRatio: number;
  /** Extra reasoning/thinking tokens as a fraction of outputTokensPerReq (billed at output rate). Default 0. */
  reasoningTokenMultiplier?: number;
  /** Multiplier applied to uncached input tokens for prompt-cache writes (e.g. 1.25 for Anthropic). Default 1. */
  cacheWriteMultiplier?: number;
  /** Applies a 50% batch API discount when true. Default false. */
  batchDiscount?: boolean;
}

export interface WorkloadPreset extends WorkloadParams {
  id: WorkloadPresetId;
  label: string;
}

export const WORKLOAD_PRESETS: Record<WorkloadPresetId, WorkloadPreset> = {
  chat: {
    id: "chat",
    label: "Chat / Assistant",
    inputTokensPerReq: 1500,
    outputTokensPerReq: 400,
    requestsPerDay: 1000,
    cacheHitRatio: 0.2,
  },
  coding: {
    id: "coding",
    label: "Coding Agent",
    inputTokensPerReq: 12000,
    outputTokensPerReq: 1500,
    requestsPerDay: 250,
    cacheHitRatio: 0.5,
  },
  bulk: {
    id: "bulk",
    label: "Bulk Summarization",
    inputTokensPerReq: 8000,
    outputTokensPerReq: 500,
    requestsPerDay: 5000,
    cacheHitRatio: 0,
  },
};

export type ModelPricingFields = Pick<
  ModelItem,
  "inputPerMtok" | "outputPerMtok" | "cachedInputPerMtok"
>;

export interface WorkloadCostEstimate {
  hasPricing: boolean;
  perRequestUsd: number | null;
  dailyUsd: number | null;
  monthlyUsd: number | null;
  annualUsd: number | null;
}

export type ModalityCategory = "image" | "video" | "audio" | "text";

export interface CheaperAlternative {
  model: ModelItem;
  estimate: WorkloadCostEstimate;
  monthlyUsd: number;
  savingsUsd: number;
  savingsPct: number;
  modalityCategory: ModalityCategory;
  priceCheckedAt: string | null;
  contextTokens: number | null;
  intelligenceIndex: number | null;
}

export interface CheaperAlternativesOptions {
  /** Require candidates to support all non-text input modalities (image/audio/video) of the target model. */
  matchInputModalities?: boolean;
  /** Exclude candidates that add output modalities (image/audio/video) absent from the target model. */
  matchOutputModalities?: boolean;
  /** Require candidates to offer at least the target model's context window when known. */
  minContextMatch?: boolean;
}

export type ApiProviderMode = "auto" | "openrouter" | "direct";

export interface ApiSnippets {
  modelId: string;
  curl: string;
  typescript: string;
  python: string;
  ollama?: string;
  provider: "openrouter" | "direct";
  hasDirectProvider: boolean;
}

export const MAX_REQUESTS_PER_DAY = 100_000_000;
export const MAX_TOKENS_PER_REQ = 10_000_000;
export const MAX_REASONING_MULTIPLIER = 20;
export const MAX_CACHE_WRITE_MULTIPLIER = 10;

function isValidPrice(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0;
}

export function formatCompactTokens(total: number): string {
  if (!Number.isFinite(total) || total < 0) return "0";
  if (total >= 1_000_000_000_000) return `${(total / 1_000_000_000_000).toFixed(1)}T`;
  if (total >= 1_000_000_000) return `${(total / 1_000_000_000).toFixed(1)}B`;
  if (total >= 1_000_000) return `${(total / 1_000_000).toFixed(1)}M`;
  if (total >= 1_000) return `${Math.round(total / 1_000)}K`;
  return String(Math.round(total));
}

function sanitizeNonNegative(value: number, max: number): number {
  if (value === Number.POSITIVE_INFINITY) return max;
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(value, max);
}

function sanitizeCacheHitRatio(value: number): number {
  if (value === Number.POSITIVE_INFINITY) return 1;
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function sanitizeReasoningMultiplier(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) return 0;
  return Math.min(MAX_REASONING_MULTIPLIER, value);
}

function sanitizeCacheWriteMultiplier(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return 1;
  return Math.min(MAX_CACHE_WRITE_MULTIPLIER, value);
}

export function isDefaultChatWorkload(params: WorkloadParams): boolean {
  const base = WORKLOAD_PRESETS.chat;
  return (
    params.inputTokensPerReq === base.inputTokensPerReq &&
    params.outputTokensPerReq === base.outputTokensPerReq &&
    params.requestsPerDay === base.requestsPerDay &&
    Math.abs(params.cacheHitRatio - base.cacheHitRatio) < 1e-6 &&
    sanitizeReasoningMultiplier(params.reasoningTokenMultiplier) === 0 &&
    Math.abs(sanitizeCacheWriteMultiplier(params.cacheWriteMultiplier) - 1) < 1e-6 &&
    !params.batchDiscount
  );
}

export function parseWorkloadParamsFromSearchParams(
  params: URLSearchParams,
): WorkloadParams | null {
  const hasAny =
    params.has("in") ||
    params.has("out") ||
    params.has("rpd") ||
    params.has("cache") ||
    params.has("reason") ||
    params.has("cwrite") ||
    params.has("batch");
  if (!hasAny) return null;

  const base = WORKLOAD_PRESETS.chat;
  const readNum = (key: string, fallback: number, max: number) => {
    const raw = params.get(key);
    if (raw === null || raw.trim() === "") return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.min(n, max);
  };

  return {
    inputTokensPerReq: readNum("in", base.inputTokensPerReq, MAX_TOKENS_PER_REQ),
    outputTokensPerReq: readNum("out", base.outputTokensPerReq, MAX_TOKENS_PER_REQ),
    requestsPerDay: readNum("rpd", base.requestsPerDay, MAX_REQUESTS_PER_DAY),
    cacheHitRatio: params.has("cache")
      ? sanitizeCacheHitRatio(Number(params.get("cache")))
      : base.cacheHitRatio,
    reasoningTokenMultiplier: params.has("reason")
      ? sanitizeReasoningMultiplier(Number(params.get("reason")))
      : 0,
    cacheWriteMultiplier: params.has("cwrite")
      ? sanitizeCacheWriteMultiplier(Number(params.get("cwrite")))
      : 1,
    batchDiscount: params.get("batch") === "1",
  };
}

export function serializeWorkloadParamsToSearchParams(
  params: WorkloadParams,
  target: URLSearchParams,
): void {
  const keys = ["in", "out", "rpd", "cache", "reason", "cwrite", "batch"];
  for (const key of keys) target.delete(key);
  if (isDefaultChatWorkload(params)) return;

  target.set(
    "in",
    String(Math.round(sanitizeNonNegative(params.inputTokensPerReq, MAX_TOKENS_PER_REQ))),
  );
  target.set(
    "out",
    String(Math.round(sanitizeNonNegative(params.outputTokensPerReq, MAX_TOKENS_PER_REQ))),
  );
  target.set(
    "rpd",
    String(Math.round(sanitizeNonNegative(params.requestsPerDay, MAX_REQUESTS_PER_DAY))),
  );
  target.set("cache", String(Number(sanitizeCacheHitRatio(params.cacheHitRatio).toFixed(2))));

  const reason = sanitizeReasoningMultiplier(params.reasoningTokenMultiplier);
  if (reason > 0) target.set("reason", String(Number(reason.toFixed(2))));

  const cwrite = sanitizeCacheWriteMultiplier(params.cacheWriteMultiplier);
  if (Math.abs(cwrite - 1) >= 1e-6) target.set("cwrite", String(Number(cwrite.toFixed(2))));

  if (params.batchDiscount) target.set("batch", "1");
}

export function estimateWorkloadCost(
  model: ModelPricingFields,
  params: WorkloadParams,
): WorkloadCostEstimate {
  if (
    !isValidPrice(model.inputPerMtok) ||
    !isValidPrice(model.outputPerMtok) ||
    !hasPublishedTokenPrice(model.inputPerMtok, model.outputPerMtok)
  ) {
    return {
      hasPricing: false,
      perRequestUsd: null,
      dailyUsd: null,
      monthlyUsd: null,
      annualUsd: null,
    };
  }

  const inputPerMtok = model.inputPerMtok;
  const outputPerMtok = model.outputPerMtok;
  const cachedInputPerMtok = isValidPrice(model.cachedInputPerMtok)
    ? model.cachedInputPerMtok
    : inputPerMtok;

  const inputTokens = sanitizeNonNegative(params.inputTokensPerReq, MAX_TOKENS_PER_REQ);
  const outputTokens = sanitizeNonNegative(params.outputTokensPerReq, MAX_TOKENS_PER_REQ);
  const requestsPerDay = sanitizeNonNegative(params.requestsPerDay, MAX_REQUESTS_PER_DAY);
  const cacheHitRatio = sanitizeCacheHitRatio(params.cacheHitRatio);
  const reasoningMultiplier = sanitizeReasoningMultiplier(params.reasoningTokenMultiplier);
  const cacheWriteMultiplier =
    cacheHitRatio > 0 ? sanitizeCacheWriteMultiplier(params.cacheWriteMultiplier) : 1;
  const batchFactor = params.batchDiscount ? 0.5 : 1;

  const uncachedInputTokens = inputTokens * (1 - cacheHitRatio);
  const cachedInputTokens = inputTokens * cacheHitRatio;

  const inputCostPerReq =
    (uncachedInputTokens / 1_000_000) * inputPerMtok * cacheWriteMultiplier +
    (cachedInputTokens / 1_000_000) * cachedInputPerMtok;
  const effectiveOutputTokens = outputTokens * (1 + reasoningMultiplier);
  const outputCostPerReq = (effectiveOutputTokens / 1_000_000) * outputPerMtok;

  const perRequestUsd = (inputCostPerReq + outputCostPerReq) * batchFactor;
  const dailyUsd = perRequestUsd * requestsPerDay;
  const monthlyUsd = dailyUsd * 30;
  const annualUsd = dailyUsd * 365;

  if (!Number.isFinite(perRequestUsd) || !Number.isFinite(annualUsd)) {
    return {
      hasPricing: false,
      perRequestUsd: null,
      dailyUsd: null,
      monthlyUsd: null,
      annualUsd: null,
    };
  }

  return {
    hasPricing: true,
    perRequestUsd,
    dailyUsd,
    monthlyUsd,
    annualUsd,
  };
}

const LEGACY_GENERATION_SLUGS = new Set([
  "claude-sonnet-4",
  "claude-opus-4",
  "claude-3-7-sonnet",
  "claude-3-5-sonnet",
  "claude-3-5-haiku",
  "gpt-4-1",
  "gpt-4-1-mini",
  "gpt-4-1-nano",
  "gpt-4o",
  "gpt-4o-mini",
  "o3",
  "o1",
  "o1-mini",
  "gemini-2-5-pro",
  "gemini-2-5-flash",
  "gemini-2-5-flash-lite",
  "gemini-2-0-flash",
  "gemini-1-5-pro",
  "gemini-1-5-flash",
  "deepseek-r1",
  "deepseek-v3",
  "llama-4-maverick",
  "llama-3-3-70b",
  "llama-3-1-405b",
  "llama-3-1-70b",
  "llama-3-1-8b",
  "mistral-small-3-1",
  "grok-3",
  "grok-2",
  "qwen3-235b",
  "qwen-2-5-coder-32b",
]);

const LEGACY_SLUG_PATTERNS = [
  /^gpt-3(?:[.-]|$)/,
  /^gpt-4(?:o|-\d|-turbo|$)/,
  /^claude-(?:2|3)(?:-|$)/,
  /^gemini-1(?:[.-]|$)/,
  /^gemini-2(?:[.-]0|-0)/,
  /^llama-3(?:[.-]|$)/,
  /^qwen-?2(?:[.-]|$)/,
  /^mistral-(?:7b|8x7b|8x22b)(?:-|$)/,
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_ALTERNATIVE_AGE_LAG_DAYS = 365;

export function getModalityCategory(model: Pick<ModelItem, "modalitiesOut">): ModalityCategory {
  const outs = (model.modalitiesOut ?? []).map((m) => m.trim().toLowerCase());
  if (outs.includes("image")) return "image";
  if (outs.includes("video")) return "video";
  if (outs.includes("audio") && !outs.includes("text")) return "audio";
  return "text";
}

export function isLegacyGenerationSlug(slug: string): boolean {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return false;
  if (LEGACY_GENERATION_SLUGS.has(normalized)) return true;
  return LEGACY_SLUG_PATTERNS.some((pattern) => pattern.test(normalized));
}

function parseReleaseTimestamp(releasedAt: string | null | undefined): number | null {
  if (!releasedAt) return null;
  const trimmed = releasedAt.trim();
  if (!trimmed || trimmed === "—") return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function isActiveModel(model: Pick<ModelItem, "status">): boolean {
  const normalized = model.status?.trim().toLowerCase();
  return !normalized || normalized === "active";
}

function hasVerifiedPrice(model: Pick<ModelItem, "priceCheckedAt">): boolean {
  return Boolean(model.priceCheckedAt && model.priceCheckedAt.trim().length > 0);
}

function hasScoredIntelligence(model: Pick<ModelItem, "intelligenceIndex">): boolean {
  return model.intelligenceIndex !== null && Number.isFinite(model.intelligenceIndex);
}

function hasRequiredInputModalities(source: ModelItem, candidate: ModelItem): boolean {
  const required = (source.modalitiesIn ?? [])
    .map((m) => m.trim().toLowerCase())
    .filter((m) => m === "image" || m === "audio" || m === "video");
  if (required.length === 0) return true;

  const supported = new Set((candidate.modalitiesIn ?? []).map((m) => m.trim().toLowerCase()));
  return required.every((mod) => supported.has(mod));
}

function hasCompatibleOutputModalities(source: ModelItem, candidate: ModelItem): boolean {
  const sourceOut = new Set((source.modalitiesOut ?? []).map((m) => m.trim().toLowerCase()));
  const candOut = (candidate.modalitiesOut ?? []).map((m) => m.trim().toLowerCase());
  // Prevent specialized audio/image/video generators from appearing as drop-in replacements for plain text models.
  return !candOut.some(
    (mod) => (mod === "audio" || mod === "image" || mod === "video") && !sourceOut.has(mod),
  );
}

function matchesMinContext(source: ModelItem, candidate: ModelItem): boolean {
  if (source.contextTokens === null || source.contextTokens <= 0) return true;
  if (candidate.contextTokens === null || candidate.contextTokens <= 0) return false;
  return candidate.contextTokens >= source.contextTokens;
}

export function findCheaperAlternatives(
  model: ModelItem,
  allModels: readonly ModelItem[],
  params: WorkloadParams,
  limit = 3,
  options?: CheaperAlternativesOptions,
): CheaperAlternative[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (safeLimit === 0) return [];

  const currentEstimate = estimateWorkloadCost(model, params);
  if (
    !currentEstimate.hasPricing ||
    currentEstimate.monthlyUsd === null ||
    currentEstimate.monthlyUsd <= 0
  ) {
    return [];
  }

  const targetCategory = getModalityCategory(model);
  const targetReleaseMs = parseReleaseTimestamp(model.releasedAt);
  const currentMonthly = currentEstimate.monthlyUsd;
  const eligible: CheaperAlternative[] = [];

  for (const candidate of allModels) {
    if (candidate.slug === model.slug) continue;
    if (!isActiveModel(candidate)) continue;
    if (isLegacyGenerationSlug(candidate.slug)) continue;
    if (getModalityCategory(candidate) !== targetCategory) continue;
    if (options?.matchOutputModalities && !hasCompatibleOutputModalities(model, candidate)) {
      continue;
    }
    if (options?.matchInputModalities && !hasRequiredInputModalities(model, candidate)) {
      continue;
    }
    if (options?.minContextMatch && !matchesMinContext(model, candidate)) {
      continue;
    }

    const estimate = estimateWorkloadCost(candidate, params);
    if (!estimate.hasPricing || estimate.monthlyUsd === null) continue;
    if (estimate.monthlyUsd >= currentMonthly) continue;

    const savingsUsd = currentMonthly - estimate.monthlyUsd;
    const savingsPct = (savingsUsd / currentMonthly) * 100;

    eligible.push({
      model: candidate,
      estimate,
      monthlyUsd: estimate.monthlyUsd,
      savingsUsd,
      savingsPct,
      modalityCategory: targetCategory,
      priceCheckedAt: candidate.priceCheckedAt ?? null,
      contextTokens: candidate.contextTokens ?? null,
      intelligenceIndex: candidate.intelligenceIndex ?? null,
    });
  }

  // Exclude candidates > 365 days older than the target model when newer valid alternatives exist.
  let candidates = eligible;
  if (targetReleaseMs !== null && eligible.length > 0) {
    const newerValid = eligible.filter((alt) => {
      const altReleaseMs = parseReleaseTimestamp(alt.model.releasedAt);
      if (altReleaseMs === null) return false;
      return (targetReleaseMs - altReleaseMs) / MS_PER_DAY <= MAX_ALTERNATIVE_AGE_LAG_DAYS;
    });
    if (newerValid.length > 0) {
      candidates = newerValid;
    }
  }

  candidates.sort((a, b) => {
    if (targetCategory === "text") {
      const aScored = hasScoredIntelligence(a.model) ? 1 : 0;
      const bScored = hasScoredIntelligence(b.model) ? 1 : 0;
      if (bScored !== aScored) return bScored - aScored;
    }

    const aVerified = hasVerifiedPrice(a.model) ? 1 : 0;
    const bVerified = hasVerifiedPrice(b.model) ? 1 : 0;
    if (bVerified !== aVerified) return bVerified - aVerified;

    const aIntel = a.intelligenceIndex ?? -Infinity;
    const bIntel = b.intelligenceIndex ?? -Infinity;
    if (bIntel !== aIntel) return bIntel - aIntel;

    if (a.monthlyUsd !== b.monthlyUsd) return a.monthlyUsd - b.monthlyUsd;

    const aRelease = parseReleaseTimestamp(a.model.releasedAt) ?? -Infinity;
    const bRelease = parseReleaseTimestamp(b.model.releasedAt) ?? -Infinity;
    if (bRelease !== aRelease) return bRelease - aRelease;

    return a.model.slug.localeCompare(b.model.slug);
  });

  return candidates.slice(0, safeLimit);
}

export function formatSavingsPct(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return "0%";
  if (pct < 1) return "-<1%";
  if (pct < 100 && Math.round(pct) >= 100) return "-99%";
  return `-${Math.round(pct)}%`;
}

export function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) return "—";
  if (value === 0) return "$0.00";
  if (value < 0.0001) return "<$0.0001";
  if (value < 0.00995) return `$${value.toFixed(4)}`;
  if (value < 0.0995) return `$${value.toFixed(3)}`;
  if (value < 1) return `$${value.toFixed(2)}`;
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Strip ASCII C0 control characters (\u0000-\u001F) and DEL (\u007F).
 * Kept inline so client components never transitively import node:net.
 */
function escapePosixSingleQuotes(value: string): string {
  return value.replace(/'/g, "'\\''");
}

interface ProviderApiConfig {
  endpointUrl: string;
  baseUrl: string;
  envVar: string;
  kind: "anthropic" | "openai";
  provider: "openrouter" | "direct";
}

const OPENROUTER_API_CONFIG: ProviderApiConfig = {
  endpointUrl: "https://openrouter.ai/api/v1/chat/completions",
  baseUrl: "https://openrouter.ai/api/v1",
  envVar: "OPENROUTER_API_KEY",
  kind: "openai",
  provider: "openrouter",
};

function getDirectProviderConfig(companySlug: string): ProviderApiConfig | null {
  switch (companySlug) {
    case "anthropic":
      return {
        endpointUrl: "https://api.anthropic.com/v1/messages",
        baseUrl: "https://api.anthropic.com",
        envVar: "ANTHROPIC_API_KEY",
        kind: "anthropic",
        provider: "direct",
      };
    case "openai":
      return {
        endpointUrl: "https://api.openai.com/v1/chat/completions",
        baseUrl: "https://api.openai.com/v1",
        envVar: "OPENAI_API_KEY",
        kind: "openai",
        provider: "direct",
      };
    case "deepseek":
      return {
        endpointUrl: "https://api.deepseek.com/v1/chat/completions",
        baseUrl: "https://api.deepseek.com/v1",
        envVar: "DEEPSEEK_API_KEY",
        kind: "openai",
        provider: "direct",
      };
    case "google":
      return {
        endpointUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
        envVar: "GEMINI_API_KEY",
        kind: "openai",
        provider: "direct",
      };
    case "xai":
      return {
        endpointUrl: "https://api.x.ai/v1/chat/completions",
        baseUrl: "https://api.x.ai/v1",
        envVar: "XAI_API_KEY",
        kind: "openai",
        provider: "direct",
      };
    case "mistral":
      return {
        endpointUrl: "https://api.mistral.ai/v1/chat/completions",
        baseUrl: "https://api.mistral.ai/v1",
        envVar: "MISTRAL_API_KEY",
        kind: "openai",
        provider: "direct",
      };
    default:
      return null;
  }
}

function resolveProviderApiConfig(
  model: Pick<ModelItem, "companySlug">,
  modelId: string,
  providerMode: ApiProviderMode = "auto",
): { config: ProviderApiConfig; modelId: string; hasDirectProvider: boolean } {
  const directConfig = getDirectProviderConfig(model.companySlug);
  const hasDirectProvider = directConfig !== null;

  if (providerMode === "openrouter") {
    return { config: OPENROUTER_API_CONFIG, modelId, hasDirectProvider };
  }

  if (providerMode === "direct" && directConfig) {
    // Strip OpenRouter vendor prefix (e.g. "anthropic/claude-..." -> "claude-...") for direct API calls.
    const slashIdx = modelId.indexOf("/");
    const directId =
      slashIdx > 0 && slashIdx < modelId.length - 1 ? modelId.slice(slashIdx + 1) : modelId;
    return { config: directConfig, modelId: directId, hasDirectProvider };
  }

  if (modelId.includes("/")) {
    return { config: OPENROUTER_API_CONFIG, modelId, hasDirectProvider };
  }

  return {
    config: directConfig ?? OPENROUTER_API_CONFIG,
    modelId,
    hasDirectProvider,
  };
}

export function buildApiSnippets(
  model: Pick<ModelItem, "apiId" | "slug" | "companySlug" | "openWeights"> & { name?: string },
  options?: { providerMode?: ApiProviderMode },
): ApiSnippets {
  const rawId =
    sanitizeModelId(model.apiId ?? model.slug) || sanitizeModelId(model.slug) || "model";
  const {
    config,
    modelId: cleanId,
    hasDirectProvider,
  } = resolveProviderApiConfig(model, rawId, options?.providerMode ?? "auto");
  const jsonModelId = JSON.stringify(cleanId);

  let curl: string;
  let typescript: string;
  let python: string;

  if (config.kind === "anthropic") {
    const jsonPayload = JSON.stringify(
      {
        model: cleanId,
        max_tokens: 1024,
        messages: [{ role: "user", content: "Summarize this architecture in 3 bullets." }],
      },
      null,
      2,
    );
    curl = [
      `curl ${config.endpointUrl} \\`,
      `  -H "x-api-key: $${config.envVar}" \\`,
      `  -H "anthropic-version: 2023-06-01" \\`,
      `  -H "content-type: application/json" \\`,
      `  -d '${escapePosixSingleQuotes(jsonPayload)}'`,
    ].join("\n");

    typescript = [
      `import Anthropic from "@anthropic-ai/sdk";`,
      ``,
      `const client = new Anthropic({ apiKey: process.env.${config.envVar} });`,
      `const response = await client.messages.create({`,
      `  model: ${jsonModelId},`,
      `  max_tokens: 1024,`,
      `  messages: [{ role: "user", content: "Summarize this architecture in 3 bullets." }],`,
      `});`,
      `console.log(response.content);`,
    ].join("\n");

    python = [
      `import os`,
      `from anthropic import Anthropic`,
      ``,
      `client = Anthropic(api_key=os.environ[${JSON.stringify(config.envVar)}])`,
      `response = client.messages.create(`,
      `    model=${jsonModelId},`,
      `    max_tokens=1024,`,
      `    messages=[{"role": "user", "content": "Summarize this architecture in 3 bullets."}],`,
      `)`,
      `print(response.content)`,
    ].join("\n");
  } else {
    const jsonPayload = JSON.stringify(
      {
        model: cleanId,
        messages: [{ role: "user", content: "Summarize this architecture in 3 bullets." }],
      },
      null,
      2,
    );
    curl = [
      `curl ${config.endpointUrl} \\`,
      `  -H "Authorization: Bearer $${config.envVar}" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -d '${escapePosixSingleQuotes(jsonPayload)}'`,
    ].join("\n");

    const needsBaseUrl = config.baseUrl !== "https://api.openai.com/v1";
    typescript = [
      `import OpenAI from "openai";`,
      ``,
      needsBaseUrl
        ? `const client = new OpenAI({ baseURL: ${JSON.stringify(config.baseUrl)}, apiKey: process.env.${config.envVar} });`
        : `const client = new OpenAI({ apiKey: process.env.${config.envVar} });`,
      `const response = await client.chat.completions.create({`,
      `  model: ${jsonModelId},`,
      `  messages: [{ role: "user", content: "Summarize this architecture in 3 bullets." }],`,
      `});`,
      `console.log(response.choices[0]?.message?.content);`,
    ].join("\n");

    python = [
      `import os`,
      `from openai import OpenAI`,
      ``,
      needsBaseUrl
        ? `client = OpenAI(base_url=${JSON.stringify(config.baseUrl)}, api_key=os.environ[${JSON.stringify(config.envVar)}])`
        : `client = OpenAI(api_key=os.environ[${JSON.stringify(config.envVar)}])`,
      `response = client.chat.completions.create(`,
      `    model=${jsonModelId},`,
      `    messages=[{"role": "user", "content": "Summarize this architecture in 3 bullets."}],`,
      `)`,
      `print(response.choices[0].message.content)`,
    ].join("\n");
  }

  if (model.openWeights) {
    const entry = resolveOllamaEntry({
      slug: sanitizeModelId(model.slug),
      name: model.name ?? model.slug,
      openWeights: model.openWeights,
    });
    if (entry) {
      const ollama = entry.command
        ? entry.command
        : `# No verified Ollama tag mapped yet — search Ollama Library:\n# ${entry.url}`;
      return {
        modelId: cleanId,
        curl,
        typescript,
        python,
        ollama,
        provider: config.provider,
        hasDirectProvider,
      };
    }
  }

  return {
    modelId: cleanId,
    curl,
    typescript,
    python,
    provider: config.provider,
    hasDirectProvider,
  };
}
