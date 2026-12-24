import type { ModelItem } from "@/lib/data/types";

export type WorkloadPresetId = "chat" | "coding" | "bulk";

export interface WorkloadParams {
  inputTokensPerReq: number;
  outputTokensPerReq: number;
  requestsPerDay: number;
  cacheHitRatio: number;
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

export interface ApiSnippets {
  modelId: string;
  curl: string;
  typescript: string;
  python: string;
  ollama?: string;
}

export const MAX_REQUESTS_PER_DAY = 100_000_000;
export const MAX_TOKENS_PER_REQ = 10_000_000;

function isValidPrice(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0;
}

function sanitizeNonNegative(value: number, max: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(value, max);
}

function sanitizeCacheHitRatio(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function estimateWorkloadCost(
  model: ModelPricingFields,
  params: WorkloadParams,
): WorkloadCostEstimate {
  if (!isValidPrice(model.inputPerMtok) || !isValidPrice(model.outputPerMtok)) {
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

  const uncachedInputTokens = inputTokens * (1 - cacheHitRatio);
  const cachedInputTokens = inputTokens * cacheHitRatio;

  const inputCostPerReq =
    (uncachedInputTokens / 1_000_000) * inputPerMtok +
    (cachedInputTokens / 1_000_000) * cachedInputPerMtok;
  const outputCostPerReq = (outputTokens / 1_000_000) * outputPerMtok;

  const perRequestUsd = inputCostPerReq + outputCostPerReq;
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

export function findCheaperAlternatives(
  model: ModelItem,
  allModels: ModelItem[],
  params: WorkloadParams,
  limit = 3,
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
      if (altReleaseMs === null) return true;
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

    if (b.monthlyUsd !== a.monthlyUsd) return b.monthlyUsd - a.monthlyUsd;

    const dateCmp = (b.model.releasedAt ?? "").localeCompare(a.model.releasedAt ?? "");
    if (dateCmp !== 0) return dateCmp;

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
  if (value === null || !Number.isFinite(value)) return "—";
  if (value <= 0) return "$0.00";
  if (value < 0.0001) return "<$0.0001";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 0.1) return `$${value.toFixed(3)}`;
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
function stripControlChars(input: string): string {
  let result = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      result += input[i];
    }
  }
  return result;
}

function sanitizeModelId(raw: string): string {
  const cleaned = stripControlChars(raw)
    .replace(/[\r\n\t\u0085\u2028\u2029]/g, "")
    .trim();
  return cleaned;
}

function escapePosixSingleQuotes(value: string): string {
  return value.replace(/'/g, "'\\''");
}

interface ProviderApiConfig {
  endpointUrl: string;
  baseUrl: string;
  envVar: string;
  kind: "anthropic" | "openai";
}

function resolveProviderApiConfig(
  model: Pick<ModelItem, "companySlug">,
  modelId: string,
): ProviderApiConfig {
  if (modelId.includes("/")) {
    return {
      endpointUrl: "https://openrouter.ai/api/v1/chat/completions",
      baseUrl: "https://openrouter.ai/api/v1",
      envVar: "OPENROUTER_API_KEY",
      kind: "openai",
    };
  }

  switch (model.companySlug) {
    case "anthropic":
      return {
        endpointUrl: "https://api.anthropic.com/v1/messages",
        baseUrl: "https://api.anthropic.com",
        envVar: "ANTHROPIC_API_KEY",
        kind: "anthropic",
      };
    case "openai":
      return {
        endpointUrl: "https://api.openai.com/v1/chat/completions",
        baseUrl: "https://api.openai.com/v1",
        envVar: "OPENAI_API_KEY",
        kind: "openai",
      };
    case "deepseek":
      return {
        endpointUrl: "https://api.deepseek.com/v1/chat/completions",
        baseUrl: "https://api.deepseek.com/v1",
        envVar: "DEEPSEEK_API_KEY",
        kind: "openai",
      };
    case "google":
      return {
        endpointUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
        envVar: "GEMINI_API_KEY",
        kind: "openai",
      };
    case "xai":
      return {
        endpointUrl: "https://api.x.ai/v1/chat/completions",
        baseUrl: "https://api.x.ai/v1",
        envVar: "XAI_API_KEY",
        kind: "openai",
      };
    case "mistral":
      return {
        endpointUrl: "https://api.mistral.ai/v1/chat/completions",
        baseUrl: "https://api.mistral.ai/v1",
        envVar: "MISTRAL_API_KEY",
        kind: "openai",
      };
    default:
      return {
        endpointUrl: "https://openrouter.ai/api/v1/chat/completions",
        baseUrl: "https://openrouter.ai/api/v1",
        envVar: "OPENROUTER_API_KEY",
        kind: "openai",
      };
  }
}

export function buildApiSnippets(
  model: Pick<ModelItem, "apiId" | "slug" | "companySlug" | "openWeights">,
): ApiSnippets {
  const cleanId =
    sanitizeModelId(model.apiId ?? model.slug) || sanitizeModelId(model.slug) || "model";
  const jsonModelId = JSON.stringify(cleanId);
  const config = resolveProviderApiConfig(model, cleanId);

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
    const safeShellId = escapePosixSingleQuotes(cleanId);
    const ollama = `ollama run '${safeShellId}'`;
    return { modelId: cleanId, curl, typescript, python, ollama };
  }

  return { modelId: cleanId, curl, typescript, python };
}
