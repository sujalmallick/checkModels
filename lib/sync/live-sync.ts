import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { IMMEDIATE_REVALIDATE_PROFILE, MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { createWriteDbClient, type DbClient } from "@/lib/db";
import { recordSyncRun } from "@/lib/db/rollback";
import {
  auditLog,
  benchmarks,
  changelog,
  companies,
  models,
  prices,
  publishSnapshots,
  scores,
  sources,
  stagingChanges,
} from "@/lib/db/schema";
import { formatReleaseChangelogSummary, isPlausibleDeprecationDate } from "@/lib/changelog";
import { readBoundedText } from "@/lib/api/read-bounded-text";
import { formatPrice } from "@/lib/pricing";
import { stripControlChars, validateIngestionUrl } from "@/lib/security/sanitize";
import {
  companyNameKey,
  isMergedModelStatus,
  mergedTargetSlug,
  stripVendorApiId,
} from "@/lib/model-identity";
import { stripMarkdownLinks } from "@/lib/model-display";

export const MAX_AUTO_PRICE_RATIO = 3;
export const SCHEMA_DRIFT_MAX_DROP_RATIO = 0.5;
const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

export class SchemaDriftError extends Error {
  constructor(
    public readonly sourceName: string,
    public readonly validCount: number,
    public readonly totalCount: number,
  ) {
    super(
      `Schema drift detected in ${sourceName}: ${validCount}/${totalCount} rows matched schema`,
    );
    this.name = "SchemaDriftError";
  }
}

export class SyncAlreadyRunningError extends Error {
  constructor(message = "Another live sync is already running.") {
    super(message);
    this.name = "SyncAlreadyRunningError";
  }
}

const LIVE_SYNC_ADVISORY_LOCK_KEY = 724_910_384;

/**
 * Pure guardrail deciding whether an OpenRouter price update for an existing model
 * is safe to auto-publish (append-only) or must be staged for manual review.
 */
export function parseNullablePriceNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function areNullablePricesEqual(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
): boolean {
  const numA = parseNullablePriceNumber(a);
  const numB = parseNullablePriceNumber(b);
  if (numA === null && numB === null) return true;
  if (numA === null || numB === null) return false;
  return numA === numB;
}

export function isSafeAutoPriceChange(
  current: {
    inputPerMtok: number | null;
    outputPerMtok: number | null;
    cachedInputPerMtok?: number | null;
  } | null,
  next: {
    inputPerMtok: number | null;
    outputPerMtok: number | null;
    cachedInputPerMtok?: number | null;
  },
): boolean {
  const nextIn = next.inputPerMtok;
  const nextOut = next.outputPerMtok;
  if (nextIn === null && nextOut === null) return false;

  for (const val of [nextIn, nextOut]) {
    if (val !== null && (!Number.isFinite(val) || val < 0)) {
      return false;
    }
  }
  if (
    next.cachedInputPerMtok !== undefined &&
    next.cachedInputPerMtok !== null &&
    (!Number.isFinite(next.cachedInputPerMtok) || next.cachedInputPerMtok < 0)
  ) {
    return false;
  }

  // Never silently wipe an existing non-null price field (including cached input) to null
  if (current) {
    if (current.inputPerMtok !== null && nextIn === null) return false;
    if (current.outputPerMtok !== null && nextOut === null) return false;
    if (
      current.cachedInputPerMtok !== undefined &&
      current.cachedInputPerMtok !== null &&
      next.cachedInputPerMtok === null
    ) {
      return false;
    }
  }

  if (nextIn === 0 && nextOut === 0) {
    if (!current) return true;
    const currentInZeroOrNull = current.inputPerMtok === null || current.inputPerMtok === 0;
    const currentOutZeroOrNull = current.outputPerMtok === null || current.outputPerMtok === 0;
    return currentInZeroOrNull && currentOutZeroOrNull;
  }

  if (nextIn === 0 || nextOut === 0) {
    return false;
  }

  if (!current) return true;

  const pairs: Array<[number | null | undefined, number | null | undefined]> = [
    [current.inputPerMtok, nextIn],
    [current.outputPerMtok, nextOut],
    [current.cachedInputPerMtok, next.cachedInputPerMtok],
  ];
  for (const [oldVal, newVal] of pairs) {
    if (oldVal === 0 && newVal != null && newVal > 0) {
      return false;
    }
    if (oldVal != null && oldVal > 0 && newVal === 0) {
      return false;
    }
    if (oldVal != null && oldVal > 0 && newVal != null && newVal > 0) {
      const ratio = Math.max(newVal / oldVal, oldVal / newVal);
      if (ratio > MAX_AUTO_PRICE_RATIO) return false;
    }
  }

  return true;
}

export const SYNC_ALLOWED_HOSTS = new Set<string>(["openrouter.ai", "artificialanalysis.ai"]);
const SYNC_FETCH_TIMEOUT_MS = 15_000;
const MAX_SYNC_RESPONSE_BYTES = 15 * 1024 * 1024;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 250;

export const OpenRouterModelSchema = z
  .object({
    id: z.string().min(1).max(200),
    canonical_slug: z.string().max(200).optional(),
    expiration_date: z.string().nullable().optional(),
    is_open_weight: z.boolean().optional(),
    name: z.string().min(1).max(200),
    created: z.number().finite().optional(),
    description: z.string().max(4000).optional(),
    context_length: z.number().int().nonnegative().nullable().optional(),
    architecture: z
      .object({
        input_modalities: z.array(z.string().max(40)).optional(),
        output_modalities: z.array(z.string().max(40)).optional(),
      })
      .passthrough()
      .optional(),
    pricing: z
      .object({
        prompt: z.string().max(64).optional(),
        completion: z.string().max(64).optional(),
        input_cache_read: z.string().max(64).optional(),
      })
      .passthrough()
      .optional(),
    top_provider: z
      .object({
        max_completion_tokens: z.number().int().nonnegative().nullable().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const AaModelSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().min(1).max(200),
    slug: z.string().min(1).max(200),
    release_date: z.string().max(64).nullable().optional(),
    evaluations: z
      .object({
        artificial_analysis_intelligence_index: z.number().finite().nullable().optional(),
        artificial_analysis_coding_index: z.number().finite().nullable().optional(),
        artificial_analysis_agentic_index: z.number().finite().nullable().optional(),
      })
      .passthrough()
      .optional(),
    performance_v3: z
      .object({
        mean_output_tokens_per_second: z.number().finite().nonnegative().nullable().optional(),
        mean_time_to_first_token_seconds: z.number().finite().nonnegative().nullable().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export type OpenRouterModel = z.infer<typeof OpenRouterModelSchema>;
export type AaModel = z.infer<typeof AaModelSchema>;

export function parseOpenRouterPayloadWithStats(raw: unknown): {
  models: OpenRouterModel[];
  droppedCount: number;
  totalCount: number;
} {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { data?: unknown }).data)) {
    throw new Error("OpenRouter API payload missing data array");
  }
  const rows = (raw as { data: unknown[] }).data;
  const valid: OpenRouterModel[] = [];
  for (const item of rows) {
    const parsed = OpenRouterModelSchema.safeParse(item);
    if (parsed.success) valid.push(parsed.data);
  }
  return {
    models: valid,
    droppedCount: rows.length - valid.length,
    totalCount: rows.length,
  };
}

export function parseOpenRouterPayload(raw: unknown): OpenRouterModel[] {
  return parseOpenRouterPayloadWithStats(raw).models;
}

export function parseArtificialAnalysisPayloadWithStats(raw: unknown): {
  models: AaModel[];
  version: string;
  droppedCount: number;
  totalCount: number;
} {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { data?: unknown }).data)) {
    throw new Error("Artificial Analysis API payload missing data array");
  }
  const obj = raw as { intelligence_index_version?: unknown; data: unknown[] };
  const valid: AaModel[] = [];
  for (const item of obj.data) {
    const parsed = AaModelSchema.safeParse(item);
    if (parsed.success) valid.push(parsed.data);
  }
  const version =
    typeof obj.intelligence_index_version === "string" && obj.intelligence_index_version.trim()
      ? stripControlChars(obj.intelligence_index_version.trim()).slice(0, 32)
      : "v3.0";
  return {
    models: valid,
    version,
    droppedCount: obj.data.length - valid.length,
    totalCount: obj.data.length,
  };
}

export function parseArtificialAnalysisPayload(raw: unknown): {
  models: AaModel[];
  version: string;
} {
  const { models: valid, version } = parseArtificialAnalysisPayloadWithStats(raw);
  return { models: valid, version };
}

export function assertNoSchemaDrift(
  sourceName: string,
  validCount: number,
  totalCount: number,
): void {
  if (totalCount === 0) return;
  const dropRatio = (totalCount - validCount) / totalCount;
  if (validCount === 0 || dropRatio > SCHEMA_DRIFT_MAX_DROP_RATIO) {
    throw new SchemaDriftError(sourceName, validCount, totalCount);
  }
}

export interface LiveSyncResult {
  stagedModels: number;
  autoPublishedModels: number;
  stagedPrices: number;
  stagedScores: number;
  autoUpdatedPrices: number;
  autoFilledSpecs: number;
  aaMatched: number;
  aaVersion: string | null;
  droppedOpenRouter: number;
  droppedAa: number;
  warnings: string[];
  revalidated: boolean;
  syncedAt: string;
}

const TRACKED_COMPANIES: Record<
  string,
  { slug: string; name: string; website: string; blurb: string; sortOrder: number }
> = {
  anthropic: {
    slug: "anthropic",
    name: "Anthropic",
    website: "https://www.anthropic.com",
    blurb: "Claude models for coding, reasoning, and agents.",
    sortOrder: 0,
  },
  openai: {
    slug: "openai",
    name: "OpenAI",
    website: "https://openai.com",
    blurb: "GPT and reasoning models across general and agentic tasks.",
    sortOrder: 1,
  },
  google: {
    slug: "google",
    name: "Google",
    website: "https://ai.google.dev",
    blurb: "Gemini and Gemma models across multimodal and fast tiers.",
    sortOrder: 2,
  },
  deepseek: {
    slug: "deepseek",
    name: "DeepSeek",
    website: "https://www.deepseek.com",
    blurb: "Cost-efficient open-weight reasoning and chat models.",
    sortOrder: 3,
  },
  meta: {
    slug: "meta",
    name: "Meta",
    website: "https://llama.meta.com",
    blurb: "Open-weight Llama and Muse models.",
    sortOrder: 4,
  },
  "meta-llama": {
    slug: "meta",
    name: "Meta",
    website: "https://llama.meta.com",
    blurb: "Open-weight Llama and Muse models.",
    sortOrder: 4,
  },
  mistralai: {
    slug: "mistral",
    name: "Mistral",
    website: "https://mistral.ai",
    blurb: "Open-weight and commercial European frontier models.",
    sortOrder: 5,
  },
  "x-ai": {
    slug: "xai",
    name: "xAI",
    website: "https://x.ai",
    blurb: "Grok models for reasoning, coding, and real-time search.",
    sortOrder: 6,
  },
  cohere: {
    slug: "cohere",
    name: "Cohere",
    website: "https://cohere.com",
    blurb: "Enterprise Command models for RAG and tool use.",
    sortOrder: 7,
  },
  qwen: {
    slug: "qwen",
    name: "Qwen",
    website: "https://qwenlm.github.io",
    blurb: "Alibaba Qwen flagship and open-weight coding models.",
    sortOrder: 8,
  },
  perplexity: {
    slug: "perplexity",
    name: "Perplexity",
    website: "https://www.perplexity.ai",
    blurb: "Sonar search-grounded models.",
    sortOrder: 9,
  },
  moonshotai: {
    slug: "moonshot",
    name: "Moonshot",
    website: "https://www.moonshot.ai",
    blurb: "Kimi long-context and coding models.",
    sortOrder: 10,
  },
  "z-ai": {
    slug: "z-ai",
    name: "Z.ai",
    website: "https://z.ai",
    blurb: "GLM models for reasoning, coding, and agentic tasks.",
    sortOrder: 11,
  },
  minimax: {
    slug: "minimax",
    name: "MiniMax",
    website: "https://www.minimaxi.com",
    blurb: "MiniMax coding and high-efficiency models.",
    sortOrder: 12,
  },
  microsoft: {
    slug: "microsoft",
    name: "Microsoft",
    website: "https://azure.microsoft.com",
    blurb: "MAI reasoning and Azure enterprise models.",
    sortOrder: 13,
  },
  amazon: {
    slug: "amazon",
    name: "Amazon",
    website: "https://aws.amazon.com/bedrock/",
    blurb: "Amazon Nova and Ergo models on AWS Bedrock.",
    sortOrder: 14,
  },
  nvidia: {
    slug: "nvidia",
    name: "NVIDIA",
    website: "https://build.nvidia.com",
    blurb: "Nemotron open-weight models for reasoning, vision, and agents.",
    sortOrder: 15,
  },
  tencent: {
    slug: "tencent",
    name: "Tencent",
    website: "https://hunyuan.tencent.com",
    blurb: "Hunyuan open-weight multimodal and fast models.",
    sortOrder: 16,
  },
  xiaomi: {
    slug: "xiaomi",
    name: "Xiaomi",
    website: "https://huggingface.co/XiaomiMiMo",
    blurb: "MiMo open-weight reasoning and coding models.",
    sortOrder: 17,
  },
  thinkingmachines: {
    slug: "thinkingmachines",
    name: "Thinking Machines",
    website: "https://thinkingmachines.ai",
    blurb: "Inkling open-weight models for reasoning and agents.",
    sortOrder: 18,
  },
  liquid: {
    slug: "liquid",
    name: "Liquid AI",
    website: "https://www.liquid.ai",
    blurb: "Compact LFM open-weight models for fast and edge inference.",
    sortOrder: 19,
  },
  inclusionai: {
    slug: "inclusionai",
    name: "InclusionAI",
    website: "https://inclusion-ai.org",
    blurb: "Open-weight Ling and LLaDA models for reasoning and vision.",
    sortOrder: 20,
  },
  river: {
    slug: "river",
    name: "River AI",
    website: "https://river.ai",
    blurb: "Large-scale sparse MoE open-weight foundation models.",
    sortOrder: 25,
  },
  stepfun: {
    slug: "stepfun",
    name: "StepFun",
    website: "https://www.stepfun.ai",
    blurb: "Step reasoning and multimodal models for long-context tasks.",
    sortOrder: 26,
  },
  baidu: {
    slug: "baidu",
    name: "Baidu",
    website: "https://ernie.baidu.com",
    blurb: "ERNIE foundation and fast multilingual models.",
    sortOrder: 27,
  },
  upstage: {
    slug: "upstage",
    name: "Upstage",
    website: "https://www.upstage.ai",
    blurb: "Solar enterprise and compact reasoning models.",
    sortOrder: 28,
  },
  "bytedance-seed": {
    slug: "bytedance-seed",
    name: "ByteDance Seed",
    website: "https://seed.bytedance.com",
    blurb: "Seed multimodal, turbo, and compact assistant models.",
    sortOrder: 29,
  },
  "prime-intellect": {
    slug: "prime-intellect",
    name: "Prime Intellect",
    website: "https://www.primeintellect.ai",
    blurb: "Open distributed-training reasoning models.",
    sortOrder: 30,
  },
  sakana: {
    slug: "sakana",
    name: "Sakana AI",
    website: "https://sakana.ai",
    blurb: "Nature-inspired and evolutionary AI models from Tokyo.",
    sortOrder: 31,
  },
  "ibm-granite": {
    slug: "ibm-granite",
    name: "IBM Granite",
    website: "https://www.ibm.com/granite",
    blurb: "Enterprise-focused open-weight Granite models.",
    sortOrder: 32,
  },
};

export const MAX_MODELS_PER_COMPANY = 15;
export const MIN_OPEN_WEIGHTS_PER_COMPANY = 4;
const OPENROUTER_SOURCE_URL = "https://openrouter.ai/api/v1/models";
const AA_SOURCE_URL = "https://artificialanalysis.ai/api/v2/language/models/free";

const FAMILY_VARIANT_TOKENS = new Set([
  "free",
  "preview",
  "beta",
  "alpha",
  "exp",
  "experimental",
  "instruct",
  "chat",
  "thinking",
  "reasoning",
  "base",
  "it",
  "exacto",
  "nitro",
  "extended",
  "high",
  "low",
  "medium",
  "fast",
  "lite",
  "mini",
  "nano",
  "micro",
  "pro",
  "plus",
  "ultra",
  "max",
  "turbo",
  "flash",
  "air",
  "coder",
  "vision",
  "audio",
  "realtime",
  "search",
  "online",
  "moe",
]);

export function inferModelFamily(displayName: string): string {
  const cleaned = stripControlChars(displayName)
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b20\d{2}[-/]?\d{2}(?:[-/]?\d{2})?\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "General";
  if (/^o\d+(?:[- ].*)?$/i.test(cleaned)) {
    return "o-series";
  }
  const tokens = cleaned.split(" ").filter(Boolean);
  const kept: string[] = [];
  for (const token of tokens) {
    const lower = token.toLowerCase();
    const isSizeToken = /^\d+(?:\.\d+)?[bm]$/i.test(token) || /^a\d+[bm]$/i.test(token);
    const isDateStamp = /^\d{4}$/.test(token);
    if (kept.length > 0 && (FAMILY_VARIANT_TOKENS.has(lower) || isSizeToken || isDateStamp)) {
      continue;
    }
    kept.push(token);
    if (kept.length === 2) break;
  }
  const result = (kept.length > 0 ? kept.join(" ") : cleaned).slice(0, 48).trim();
  return result || "General";
}

function toPerMtokString(perTokenRaw: string | undefined): string | null {
  if (!perTokenRaw) return null;
  const parsed = Number(perTokenRaw);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const perMtok = Math.round(parsed * 1_000_000 * 1_000_000) / 1_000_000;
  // Guard Postgres numeric(12,6) upper bound (< 1_000_000)
  if (!Number.isFinite(perMtok) || perMtok >= 1_000_000) return null;
  return perMtok.toString();
}

function cleanModelDescription(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripMarkdownLinks(stripControlChars(raw)).trim().slice(0, 2000).trim();
  return cleaned.length > 0 ? cleaned : null;
}

function cleanDisplayName(rawName: string, companyName: string): string {
  const safeName = stripControlChars(rawName);
  const prefix = `${companyName}: `;
  if (safeName.startsWith(prefix)) {
    return safeName.slice(prefix.length).trim();
  }
  const colonIdx = safeName.indexOf(": ");
  if (colonIdx > 0 && colonIdx < 20) {
    return safeName.slice(colonIdx + 2).trim();
  }
  return safeName.trim();
}

function toModelSlug(openRouterId: string): string {
  const [, rawSlug = openRouterId] = openRouterId.split("/");
  return rawSlug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeMatchKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function findSourceId(db: DbClient, url: string, publisher?: string): Promise<number | null> {
  const existing = await db
    .select({ id: sources.id })
    .from(sources)
    .where(
      publisher
        ? and(eq(sources.url, url), eq(sources.publisher, publisher))
        : eq(sources.url, url),
    )
    .limit(1);
  return existing[0]?.id ?? null;
}

export interface FetchRetryOptions {
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
}

export async function fetchJsonWithRetry(
  urlString: string,
  headers: Record<string, string>,
  options: FetchRetryOptions = {},
): Promise<unknown> {
  const safeUrl = validateIngestionUrl(urlString, SYNC_ALLOWED_HOSTS);
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const fetchFn = options.fetchImpl ?? fetch;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchFn(safeUrl.toString(), {
        headers,
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(SYNC_FETCH_TIMEOUT_MS),
      });

      if (!res.ok) {
        const err = new Error(`Sync API ${safeUrl.hostname} failed with HTTP ${res.status}`);
        if (TRANSIENT_HTTP_STATUSES.has(res.status) && attempt < maxRetries) {
          lastError = err;
          await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
          continue;
        }
        throw err;
      }

      const contentLength = Number(res.headers.get("content-length") ?? 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_SYNC_RESPONSE_BYTES) {
        throw new Error(`Sync API ${safeUrl.hostname} exceeded max response size`);
      }
      const bounded = await readBoundedText(
        res as unknown as Request,
        MAX_SYNC_RESPONSE_BYTES,
        SYNC_FETCH_TIMEOUT_MS,
      );
      if (!bounded.ok) {
        if (bounded.reason === "too_large") {
          throw new Error(`Sync API ${safeUrl.hostname} body exceeded max response size`);
        }
        throw new Error(`Sync API ${safeUrl.hostname} body read failed`);
      }
      return JSON.parse(bounded.text) as unknown;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : "";
      const isNonRetryableHttp = /failed with HTTP 4\d\d/.test(msg) && !/HTTP (408|429)/.test(msg);
      const isSizeError = /exceeded max response size/.test(msg);
      if (isNonRetryableHttp || isSizeError || attempt >= maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Sync fetch failed");
}

async function fetchOpenRouterModels(): Promise<{
  models: OpenRouterModel[];
  droppedCount: number;
}> {
  const json = await fetchJsonWithRetry(OPENROUTER_SOURCE_URL, {
    Accept: "application/json",
    "User-Agent": "checkModelsSync/1.0",
  });
  const parsed = parseOpenRouterPayloadWithStats(json);
  assertNoSchemaDrift("OpenRouter", parsed.models.length, parsed.totalCount);
  return { models: parsed.models, droppedCount: parsed.droppedCount };
}

async function fetchArtificialAnalysisModels(apiKey: string): Promise<{
  models: AaModel[];
  version: string;
  droppedCount: number;
}> {
  const json = await fetchJsonWithRetry(AA_SOURCE_URL, {
    Accept: "application/json",
    "User-Agent": "checkModelsSync/1.0",
    "x-api-key": apiKey,
  });
  const parsed = parseArtificialAnalysisPayloadWithStats(json);
  assertNoSchemaDrift("Artificial Analysis", parsed.models.length, parsed.totalCount);
  return { models: parsed.models, version: parsed.version, droppedCount: parsed.droppedCount };
}

export const AA_BENCHMARK_SLUGS = [
  "aa-intelligence-index",
  "aa-coding-index",
  "aa-agentic-index",
  "aa-output-speed",
  "aa-ttft",
] as const;

export interface AaScoreSnapshot {
  intelligenceIndex: number | null;
  codingIndex: number | null;
  agenticIndex: number | null;
  outputTokensPerSec: number | null;
  ttftSeconds: number | null;
  aaVersion?: string | null;
  measuredAt?: string;
}

export const AA_SCORE_TOLERANCE = 0.001;

export function areAaScoresUnchanged(
  aaScores: AaScoreSnapshot,
  existingPreferredScores: ReadonlyMap<string, number>,
  tolerance = AA_SCORE_TOLERANCE,
): boolean {
  const metricEntries: Array<[string, number | null]> = [
    ["aa-intelligence-index", aaScores.intelligenceIndex],
    ["aa-coding-index", aaScores.codingIndex],
    ["aa-agentic-index", aaScores.agenticIndex],
    ["aa-output-speed", aaScores.outputTokensPerSec],
    ["aa-ttft", aaScores.ttftSeconds],
  ];
  const nonNullMetrics = metricEntries.filter(
    (entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]),
  );
  if (nonNullMetrics.length === 0) return true;

  return nonNullMetrics.every(([benchmarkSlug, nextValue]) => {
    const currentValue = existingPreferredScores.get(benchmarkSlug);
    if (currentValue === undefined) return false;
    return Math.abs(currentValue - nextValue) <= tolerance;
  });
}

export interface ExistingModelIdentifiers {
  slugs?: Set<string>;
  apiIds?: Set<string>;
  nameKeys?: Set<string>;
}

export function selectTrackedOpenRouterModels(
  allModels: OpenRouterModel[],
  existingIdentifiers?: ExistingModelIdentifiers,
): Array<{
  companyMeta: (typeof TRACKED_COMPANIES)[string];
  model: OpenRouterModel;
}> {
  const byCompany = new Map<
    string,
    Array<{ companyMeta: (typeof TRACKED_COMPANIES)[string]; model: OpenRouterModel }>
  >();
  const companyOrder: Array<(typeof TRACKED_COMPANIES)[string]> = [];
  const seenCompanySlugs = new Set<string>();

  for (const companyMeta of Object.values(TRACKED_COMPANIES)) {
    if (!seenCompanySlugs.has(companyMeta.slug)) {
      seenCompanySlugs.add(companyMeta.slug);
      companyOrder.push(companyMeta);
    }
  }

  for (const m of allModels) {
    if (!m.id || m.id.includes(":")) continue;
    const [prefix] = m.id.split("/");
    const companyMeta = prefix ? TRACKED_COMPANIES[prefix] : undefined;
    if (!companyMeta) continue;

    const list = byCompany.get(companyMeta.slug) ?? [];
    list.push({ companyMeta, model: m });
    byCompany.set(companyMeta.slug, list);
  }

  for (const list of byCompany.values()) {
    list.sort((a, b) => (b.model.created ?? 0) - (a.model.created ?? 0));
  }

  const selectedIds = new Set<string>();
  const claimedApiIds = new Set<string>();
  const claimedSlugs = new Set<string>();
  const selected: Array<{
    companyMeta: (typeof TRACKED_COMPANIES)[string];
    model: OpenRouterModel;
  }> = [];

  const slugs = existingIdentifiers?.slugs;
  const apiIds = existingIdentifiers?.apiIds;

  if (slugs?.size || apiIds?.size) {
    // Pass 1: direct matches on m.id or toModelSlug(m.id) across the full catalog.
    for (const companyMeta of companyOrder) {
      const list = byCompany.get(companyMeta.slug) ?? [];
      for (const entry of list) {
        const modelSlug = toModelSlug(entry.model.id);
        const matchesApiId = Boolean(
          apiIds?.has(entry.model.id) ||
          apiIds?.has(
            `${companyMeta.slug}::api::${stripVendorApiId(entry.model.id, companyMeta.slug)}`,
          ),
        );
        const matchesSlug = Boolean(slugs?.has(modelSlug));
        const matchesName = Boolean(
          existingIdentifiers?.nameKeys?.has(
            companyNameKey(companyMeta.slug, entry.model.name, companyMeta.name),
          ),
        );
        if (matchesApiId || matchesSlug || matchesName) {
          if (!selectedIds.has(entry.model.id)) {
            selectedIds.add(entry.model.id);
            selected.push(entry);
          }
          if (matchesApiId) claimedApiIds.add(entry.model.id);
          if (matchesSlug) claimedSlugs.add(modelSlug);
        }
      }
    }

    // Pass 2: fallback matches on canonical_slug when not already claimed.
    for (const companyMeta of companyOrder) {
      const list = byCompany.get(companyMeta.slug) ?? [];
      for (const entry of list) {
        if (selectedIds.has(entry.model.id)) continue;
        const canon = entry.model.canonical_slug?.trim();
        if (!canon) continue;
        const canonSlug = toModelSlug(canon);
        const matchesCanonApiId = Boolean(apiIds?.has(canon)) && !claimedApiIds.has(canon);
        const matchesCanonSlug = Boolean(slugs?.has(canonSlug)) && !claimedSlugs.has(canonSlug);
        if (matchesCanonApiId || matchesCanonSlug) {
          selectedIds.add(entry.model.id);
          selected.push(entry);
          if (matchesCanonApiId) claimedApiIds.add(canon);
          if (matchesCanonSlug) claimedSlugs.add(canonSlug);
        }
      }
    }
  }

  // Pass 3: reserve up to MIN_OPEN_WEIGHTS_PER_COMPANY newest open-weight models first
  // so labs like Google (Gemma) and OpenAI (gpt-oss) keep open-weight coverage,
  // then fill remaining slots up to MAX_MODELS_PER_COMPANY newest models per company slug.
  for (const companyMeta of companyOrder) {
    const list = byCompany.get(companyMeta.slug) ?? [];
    let pickedForCompany = 0;

    for (const entry of list) {
      if (pickedForCompany >= MIN_OPEN_WEIGHTS_PER_COMPANY) break;
      if (!entry.model.is_open_weight) continue;
      if (!selectedIds.has(entry.model.id)) {
        selectedIds.add(entry.model.id);
        selected.push(entry);
        pickedForCompany += 1;
      }
    }

    for (const entry of list) {
      if (pickedForCompany >= MAX_MODELS_PER_COMPANY) break;
      if (!selectedIds.has(entry.model.id)) {
        selectedIds.add(entry.model.id);
        selected.push(entry);
        pickedForCompany += 1;
      }
    }
  }

  return selected;
}

/**
 * Hybrid sync:
 * - Auto-publishes new OpenRouter models (when safe) and safe, reversible updates for existing models:
 *   1) new OpenRouter models (with safe initial pricing; price anomalies stage for review)
 *   2) missing contextTokens / maxOutputTokens / description (only when currently null or empty)
 *   3) OpenRouter price updates within the 3x sanity guardrail (append-only + audit_log)
 * - Stages everything else in staging_changes for manual review in /admin:
 *   1) unusual price swings (>3x or partial-$0)
 *   2) Artificial Analysis scores (pending license confirmation)
 * Never overwrites curated fields (bestFor, non-empty descriptions, guides, tier, family, status) on existing models.
 */
export interface SyncLiveModelsOptions {
  source?: "all" | "openrouter" | "artificialanalysis";
  trigger?: string;
}

export async function syncLiveModels(options: SyncLiveModelsOptions = {}): Promise<LiveSyncResult> {
  const sourceMode = options.source ?? "all";
  const trigger = options.trigger ?? "manual";
  const now = new Date();
  const warnings: string[] = [];

  let orModels: OpenRouterModel[] = [];
  let droppedOpenRouter = 0;

  try {
    if (sourceMode === "all" || sourceMode === "openrouter") {
      const orResult = await fetchOpenRouterModels();
      orModels = orResult.models;
      droppedOpenRouter = orResult.droppedCount;
      if (droppedOpenRouter > 0) {
        warnings.push(`OpenRouter skipped ${droppedOpenRouter} malformed rows`);
      }
    }
  } catch (err) {
    await recordSyncRun({
      source: sourceMode,
      trigger,
      status: "failed",
      startedAt: now,
      finishedAt: new Date(),
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }

  let aaModels: AaModel[] = [];
  let aaVersion: string | null = null;
  let droppedAa = 0;
  const aaKey = process.env.AA_API_KEY?.trim();

  if (sourceMode === "artificialanalysis" && !aaKey) {
    const err = new Error("AA_API_KEY is required when syncing Artificial Analysis only.");
    await recordSyncRun({
      source: sourceMode,
      trigger,
      status: "failed",
      startedAt: now,
      finishedAt: new Date(),
      droppedRows: droppedOpenRouter + droppedAa,
      warnings,
      errorMessage: err.message,
    });
    throw err;
  }

  if (aaKey && (sourceMode === "all" || sourceMode === "artificialanalysis")) {
    try {
      const aaResult = await fetchArtificialAnalysisModels(aaKey);
      aaModels = aaResult.models;
      aaVersion = aaResult.version;
      droppedAa = aaResult.droppedCount;
      if (droppedAa > 0) {
        warnings.push(`Artificial Analysis skipped ${droppedAa} malformed rows`);
      }
    } catch (err) {
      if (sourceMode === "artificialanalysis") {
        await recordSyncRun({
          source: sourceMode,
          trigger,
          status: "failed",
          startedAt: now,
          finishedAt: new Date(),
          droppedRows: droppedOpenRouter + droppedAa,
          warnings,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
      warnings.push(
        `Artificial Analysis fetch skipped: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    }
  }

  const aaByNormName = new Map<string, AaModel>();
  const aaBySlug = new Map<string, AaModel>();
  for (const aa of aaModels) {
    aaByNormName.set(normalizeMatchKey(aa.name), aa);
    aaBySlug.set(aa.slug.toLowerCase(), aa);
  }

  const { db, client } = createWriteDbClient();
  const stagedModels = 0;
  let autoPublishedModels = 0;
  let stagedPrices = 0;
  let stagedScores = 0;
  let autoUpdatedPrices = 0;
  let autoFilledSpecs = 0;
  let recordedDeprecations = 0;
  let aaMatched = 0;

  try {
    await db.transaction(async (tx) => {
      const txDb = tx as unknown as DbClient;
      if (typeof (tx as unknown as { execute?: unknown }).execute === "function") {
        const lockRes = await (
          tx as unknown as {
            execute: (q: unknown) => Promise<{ rows?: Array<{ locked?: boolean }> }>;
          }
        ).execute(sql`SELECT pg_try_advisory_xact_lock(${LIVE_SYNC_ADVISORY_LOCK_KEY}) AS locked`);
        const rows = Array.isArray(lockRes) ? lockRes : (lockRes?.rows ?? []);
        const locked = rows[0]?.locked;
        if (locked === false) {
          throw new SyncAlreadyRunningError();
        }
      }
      let orSourceId = await findSourceId(txDb, OPENROUTER_SOURCE_URL, "OpenRouter");
      if (!orSourceId) {
        await txDb
          .insert(sources)
          .values({
            url: OPENROUTER_SOURCE_URL,
            publisher: "OpenRouter",
            title: "OpenRouter Models API",
            fetchedAt: now,
          })
          .onConflictDoNothing();
        orSourceId = await findSourceId(txDb, OPENROUTER_SOURCE_URL, "OpenRouter");
      }
      if (!orSourceId) {
        throw new Error("Failed to resolve OpenRouter source row in sources table.");
      }
      let aaSourceId = await findSourceId(txDb, AA_SOURCE_URL, "Artificial Analysis");
      if (aaModels.length > 0 && !aaSourceId) {
        await txDb
          .insert(sources)
          .values({
            url: AA_SOURCE_URL,
            publisher: "Artificial Analysis",
            title: "Artificial Analysis Free Language Models API v2",
            fetchedAt: now,
          })
          .onConflictDoNothing();
        aaSourceId = await findSourceId(txDb, AA_SOURCE_URL, "Artificial Analysis");
      }
      aaSourceId = aaSourceId ?? orSourceId;

      const existingModels = await txDb
        .select({
          id: models.id,
          slug: models.slug,
          name: models.name,
          apiId: models.apiId,
          status: models.status,
          companyId: models.companyId,
          contextTokens: models.contextTokens,
          maxOutputTokens: models.maxOutputTokens,
          description: models.description,
          releasedAt: models.releasedAt,
        })
        .from(models);
      const modelBySlug = new Map(existingModels.map((m) => [m.slug, m]));
      const modelByApiId = new Map(
        existingModels
          .filter((m): m is typeof m & { apiId: string } => Boolean(m.apiId))
          .map((m) => [m.apiId, m]),
      );

      const preferredAaScoresByModel = new Map<number, Map<string, number>>();
      if (aaModels.length > 0) {
        const existingPreferredRows = await txDb
          .select({
            modelId: scores.modelId,
            benchmarkSlug: benchmarks.slug,
            valueNum: scores.valueNum,
          })
          .from(scores)
          .innerJoin(benchmarks, eq(scores.benchmarkId, benchmarks.id))
          .where(
            and(eq(scores.isPreferred, true), inArray(benchmarks.slug, [...AA_BENCHMARK_SLUGS])),
          )
          .orderBy(desc(scores.measuredAt), desc(scores.id));

        for (const row of existingPreferredRows) {
          if (row.valueNum === null) continue;
          const num = Number(row.valueNum);
          if (!Number.isFinite(num)) continue;
          let byBench = preferredAaScoresByModel.get(row.modelId);
          if (!byBench) {
            byBench = new Map<string, number>();
            preferredAaScoresByModel.set(row.modelId, byBench);
          }
          if (!byBench.has(row.benchmarkSlug)) {
            byBench.set(row.benchmarkSlug, num);
          }
        }
      }

      const [
        existingCompanies,
        existingActivePrices,
        existingPendingStaging,
        existingDeprecationRows,
      ] = await Promise.all([
        txDb
          .select({ id: companies.id, slug: companies.slug, name: companies.name })
          .from(companies),
        txDb
          .select({
            id: prices.id,
            modelId: prices.modelId,
            effectiveTo: prices.effectiveTo,
            inputPerMtok: prices.inputPerMtok,
            outputPerMtok: prices.outputPerMtok,
            cachedInputPerMtok: prices.cachedInputPerMtok,
          })
          .from(prices)
          .where(isNull(prices.effectiveTo))
          .orderBy(desc(prices.effectiveFrom), desc(prices.id)),
        txDb
          .select({
            entity: stagingChanges.entity,
            payload: stagingChanges.payload,
          })
          .from(stagingChanges)
          .where(eq(stagingChanges.state, "pending")),
        txDb
          .select({
            modelId: changelog.modelId,
            summary: changelog.summary,
          })
          .from(changelog)
          .where(eq(changelog.kind, "deprecation")),
      ]);

      const companyIdBySlug = new Map(existingCompanies.map((c) => [c.slug, c.id]));
      const companySlugById = new Map(existingCompanies.map((c) => [c.id, c.slug]));
      const companyNameById = new Map(existingCompanies.map((c) => [c.id, c.name]));
      const canonicalBySlug = new Map(
        existingModels.filter((m) => !isMergedModelStatus(m.status)).map((m) => [m.slug, m]),
      );
      const modelByStrippedApiId = new Map<string, (typeof existingModels)[number]>();
      const modelByCompanyName = new Map<string, (typeof existingModels)[number]>();
      const aliasToCanonical = (row: (typeof existingModels)[number]) => {
        const target = mergedTargetSlug(row.status);
        return (target ? canonicalBySlug.get(target) : undefined) ?? row;
      };
      for (const row of existingModels) {
        const canonical = aliasToCanonical(row);
        if (isMergedModelStatus(canonical.status)) continue;
        const companySlug = companySlugById.get(row.companyId);
        const stripped = stripVendorApiId(row.apiId, companySlug);
        if (stripped && companySlug) {
          const strippedKey = `${companySlug}::api::${stripped}`;
          if (!modelByStrippedApiId.has(strippedKey)) {
            modelByStrippedApiId.set(strippedKey, canonical);
          }
        }
        if (companySlug) {
          const key = companyNameKey(companySlug, row.name, companyNameById.get(row.companyId));
          if (!modelByCompanyName.has(key)) modelByCompanyName.set(key, canonical);
        }
      }
      const selected =
        orModels.length > 0
          ? selectTrackedOpenRouterModels(orModels, {
              slugs: new Set(canonicalBySlug.keys()),
              apiIds: new Set([...modelByApiId.keys(), ...modelByStrippedApiId.keys()]),
              nameKeys: new Set(modelByCompanyName.keys()),
            })
          : [];

      const activePriceByModelId = new Map<
        number,
        {
          id?: number;
          effectiveTo?: Date | null;
          inputPerMtok: string | null;
          outputPerMtok: string | null;
          cachedInputPerMtok: string | null;
        }
      >();
      for (const row of existingActivePrices) {
        if (!activePriceByModelId.has(row.modelId)) {
          activePriceByModelId.set(row.modelId, {
            id: row.id,
            effectiveTo: row.effectiveTo,
            inputPerMtok: row.inputPerMtok,
            outputPerMtok: row.outputPerMtok,
            cachedInputPerMtok: row.cachedInputPerMtok,
          });
        }
      }

      const pendingKeys = new Set<string>();
      for (const row of existingPendingStaging) {
        const payloadSlug =
          row.payload && typeof row.payload === "object" ? row.payload.slug : undefined;
        if (typeof payloadSlug === "string" && payloadSlug.length > 0) {
          pendingKeys.add(`${row.entity}:${payloadSlug}`);
        }
      }

      const deprecationSummariesByModelId = new Map<number, string[]>();
      for (const row of existingDeprecationRows) {
        const list = deprecationSummariesByModelId.get(row.modelId);
        if (list) {
          list.push(row.summary);
        } else {
          deprecationSummariesByModelId.set(row.modelId, [row.summary]);
        }
      }

      const pendingStagingInserts: Array<typeof stagingChanges.$inferInsert> = [];
      const newPriceInserts: Array<typeof prices.$inferInsert> = [];
      const priceCloseModelIds: number[] = [];
      const unchangedPriceModelIds: number[] = [];
      const pendingSnapshotMetaByModelId = new Map<
        number,
        {
          previousPriceId: number | null;
          previousEffectiveTo: Date | null;
          slug: string;
          name: string;
          previous: { inputPerMtok: number | null; outputPerMtok: number | null } | null;
          next: { inputPerMtok: number | null; outputPerMtok: number | null };
        }
      >();
      const changelogInserts: Array<typeof changelog.$inferInsert> = [];
      const auditLogInserts: Array<typeof auditLog.$inferInsert> = [];

      const stageAaScoreIfChanged = (params: {
        modelId: number;
        slug: string;
        name: string;
        aaScores: AaScoreSnapshot;
        aaBySlugMatch: AaModel | undefined;
      }): boolean => {
        const existingPreferred =
          preferredAaScoresByModel.get(params.modelId) ?? new Map<string, number>();
        if (areAaScoresUnchanged(params.aaScores, existingPreferred)) {
          return false;
        }
        const pendingKey = `score:${params.slug}`;
        if (pendingKeys.has(pendingKey)) {
          return false;
        }
        pendingKeys.add(pendingKey);
        pendingStagingInserts.push({
          entity: "score",
          entityId: params.modelId,
          payload: {
            slug: params.slug,
            name: params.name,
            aaScores: params.aaScores,
            sourceUrl: AA_SOURCE_URL,
            sourcePublisher: "Artificial Analysis",
            fetchedAt: now.toISOString(),
          },
          sourceId: aaSourceId,
          confidence: params.aaBySlugMatch ? "0.900" : "0.750",
          state: "pending",
        });
        return true;
      };

      const handledAaSlugs = new Set<string>();
      const processedSlugs = new Set<string>();
      const processedApiKeys = new Set<string>();
      const processedNameKeys = new Set<string>();

      const resolveCompanyId = async (
        companyMeta: (typeof TRACKED_COMPANIES)[string],
      ): Promise<number> => {
        const cached = companyIdBySlug.get(companyMeta.slug);
        if (cached !== undefined) return cached;

        const [insertedCompany] = await txDb
          .insert(companies)
          .values({
            slug: companyMeta.slug,
            name: companyMeta.name,
            website: companyMeta.website,
            blurb: companyMeta.blurb,
            sortOrder: companyMeta.sortOrder,
          })
          .onConflictDoNothing({ target: companies.slug })
          .returning({ id: companies.id });

        let resolvedId = insertedCompany?.id;
        if (!resolvedId) {
          const [existingCompany] = await txDb
            .select({ id: companies.id })
            .from(companies)
            .where(eq(companies.slug, companyMeta.slug))
            .limit(1);
          resolvedId = existingCompany?.id;
        }
        if (!resolvedId) {
          throw new Error(`Failed to create company row for "${companyMeta.slug}".`);
        }
        companyIdBySlug.set(companyMeta.slug, resolvedId);
        return resolvedId;
      };

      for (const { companyMeta, model } of selected) {
        const rawSlug = toModelSlug(model.id);
        if (!rawSlug) continue;
        const canon = model.canonical_slug?.trim();
        const strippedId = stripVendorApiId(model.id, companyMeta.slug);
        const canonStrippedId = canon ? stripVendorApiId(canon, companyMeta.slug) : "";
        const matched =
          modelByApiId.get(model.id) ??
          (strippedId
            ? modelByStrippedApiId.get(`${companyMeta.slug}::api::${strippedId}`)
            : undefined) ??
          modelBySlug.get(rawSlug) ??
          (canon
            ? (modelByApiId.get(canon) ??
              (canonStrippedId
                ? modelByStrippedApiId.get(`${companyMeta.slug}::api::${canonStrippedId}`)
                : undefined) ??
              modelBySlug.get(toModelSlug(canon)))
            : undefined) ??
          modelByCompanyName.get(
            companyNameKey(
              companyMeta.slug,
              cleanDisplayName(model.name, companyMeta.name),
              companyMeta.name,
            ),
          ) ??
          null;
        const existingModel = matched ? aliasToCanonical(matched) : null;
        const slug = existingModel?.slug ?? rawSlug;
        const displayName = cleanDisplayName(model.name, companyMeta.name);
        const runApiKey = strippedId ? `${companyMeta.slug}::api::${strippedId}` : "";
        const runNameKey = companyNameKey(companyMeta.slug, displayName, companyMeta.name);
        if (
          processedSlugs.has(slug) ||
          (runApiKey && processedApiKeys.has(runApiKey)) ||
          (runNameKey && !runNameKey.endsWith("::") && processedNameKeys.has(runNameKey))
        ) {
          warnings.push(`Skipped duplicate listing "${model.id}" (${displayName}) -> "${slug}"`);
          continue;
        }
        processedSlugs.add(slug);
        if (runApiKey) processedApiKeys.add(runApiKey);
        if (runNameKey && !runNameKey.endsWith("::")) processedNameKeys.add(runNameKey);
        const safeApiId = stripControlChars(model.id).trim();
        const releasedAt = model.created ? new Date(model.created * 1000).toISOString() : null;
        const cleanModalitiesIn = (model.architecture?.input_modalities ?? ["text"])
          .map((m) => stripControlChars(m).trim())
          .filter(Boolean);
        const cleanModalitiesOut = (model.architecture?.output_modalities ?? ["text"])
          .map((m) => stripControlChars(m).trim())
          .filter(Boolean);
        const modalitiesIn = cleanModalitiesIn.length > 0 ? cleanModalitiesIn : ["text"];
        const modalitiesOut = cleanModalitiesOut.length > 0 ? cleanModalitiesOut : ["text"];
        const contextTokens =
          model.context_length && model.context_length > 0 ? model.context_length : null;
        const maxOutputTokens =
          model.top_provider?.max_completion_tokens && model.top_provider.max_completion_tokens > 0
            ? model.top_provider.max_completion_tokens
            : null;
        const description = cleanModelDescription(model.description);

        const inputPerMtok = toPerMtokString(model.pricing?.prompt);
        const outputPerMtok = toPerMtokString(model.pricing?.completion);
        const cachedInputPerMtok = toPerMtokString(model.pricing?.input_cache_read);

        const aaBySlugMatch =
          aaBySlug.get(slug) ?? (rawSlug !== slug ? aaBySlug.get(rawSlug) : undefined);
        const aaByNameMatch =
          (existingModel ? aaByNormName.get(normalizeMatchKey(existingModel.name)) : undefined) ??
          aaByNormName.get(normalizeMatchKey(displayName));
        const aaMatch = aaBySlugMatch ?? aaByNameMatch;
        if (aaMatch) aaMatched += 1;

        const aaScores: AaScoreSnapshot | null =
          aaMatch && (aaMatch.evaluations || aaMatch.performance_v3)
            ? {
                intelligenceIndex:
                  aaMatch.evaluations?.artificial_analysis_intelligence_index ?? null,
                codingIndex: aaMatch.evaluations?.artificial_analysis_coding_index ?? null,
                agenticIndex: aaMatch.evaluations?.artificial_analysis_agentic_index ?? null,
                outputTokensPerSec: aaMatch.performance_v3?.mean_output_tokens_per_second ?? null,
                ttftSeconds: aaMatch.performance_v3?.mean_time_to_first_token_seconds ?? null,
                aaVersion,
                measuredAt: aaMatch.release_date ?? now.toISOString(),
              }
            : null;

        const existingModelId = existingModel?.id ?? null;

        if (!existingModelId) {
          const companyId = await resolveCompanyId(companyMeta);
          const [insertedModel] = await txDb
            .insert(models)
            .values({
              slug,
              companyId,
              name: displayName,
              family: inferModelFamily(displayName),
              apiId: safeApiId,
              tier: "General",
              status: "active",
              modalitiesIn,
              modalitiesOut,
              contextTokens,
              maxOutputTokens,
              openWeights: Boolean(model.is_open_weight),
              license: model.is_open_weight ? "Open weights" : null,
              releasedAt: releasedAt ? new Date(releasedAt) : null,
              bestFor: null,
              description,
            })
            .returning({ id: models.id });

          if (!insertedModel) {
            throw new Error(`Failed to auto-publish model "${slug}".`);
          }
          const newModelId = insertedModel.id;

          const newModelEntry = {
            id: newModelId,
            slug,
            name: displayName,
            apiId: safeApiId,
            status: "active",
            companyId,
            contextTokens,
            maxOutputTokens,
            description,
            releasedAt: releasedAt ? new Date(releasedAt) : null,
          };
          modelBySlug.set(slug, newModelEntry);
          modelByApiId.set(model.id, newModelEntry);
          if (strippedId) {
            modelByStrippedApiId.set(`${companyMeta.slug}::api::${strippedId}`, newModelEntry);
          }
          modelByCompanyName.set(
            companyNameKey(companyMeta.slug, displayName, companyMeta.name),
            newModelEntry,
          );
          existingModels.push(newModelEntry);

          if (inputPerMtok !== null || outputPerMtok !== null) {
            const nextPair = {
              inputPerMtok: inputPerMtok !== null ? Number(inputPerMtok) : null,
              outputPerMtok: outputPerMtok !== null ? Number(outputPerMtok) : null,
              cachedInputPerMtok: cachedInputPerMtok !== null ? Number(cachedInputPerMtok) : null,
            };
            if (isSafeAutoPriceChange(null, nextPair)) {
              newPriceInserts.push({
                modelId: newModelId,
                inputPerMtok,
                outputPerMtok,
                cachedInputPerMtok,
                notes: "verified: openrouter-sync",
                isPreferred: true,
                effectiveFrom: now,
                effectiveTo: null,
                lastCheckedAt: now,
                sourceId: orSourceId,
              });
            } else if (!pendingKeys.has(`price:${slug}`)) {
              pendingKeys.add(`price:${slug}`);
              pendingStagingInserts.push({
                entity: "price",
                entityId: newModelId,
                payload: {
                  slug,
                  name: displayName,
                  inputPerMtok,
                  outputPerMtok,
                  cachedInputPerMtok,
                  reason: "price_jump_guardrail",
                  sourceUrl: OPENROUTER_SOURCE_URL,
                  sourcePublisher: "OpenRouter",
                  fetchedAt: now.toISOString(),
                },
                sourceId: orSourceId,
                confidence: "0.750",
                state: "pending",
              });
              stagedPrices += 1;
            }
          }

          changelogInserts.push({
            modelId: newModelId,
            kind: "release",
            summary: formatReleaseChangelogSummary(displayName, releasedAt, now, "OpenRouter"),
            happenedAt: now,
          });

          auditLogInserts.push({
            actorGithubId: "auto-sync",
            action: "auto_publish_model",
            targetType: "model",
            targetId: String(newModelId),
            details: { slug, apiId: safeApiId, source: "OpenRouter" },
          });

          autoPublishedModels += 1;

          if (aaScores) {
            handledAaSlugs.add(slug);
            if (
              stageAaScoreIfChanged({
                modelId: newModelId,
                slug,
                name: displayName,
                aaScores,
                aaBySlugMatch,
              })
            ) {
              stagedScores += 1;
            }
          }
          continue;
        }

        // Auto-fill missing contextTokens / maxOutputTokens / description ONLY when null or empty
        if (existingModel) {
          const shouldFillContext = existingModel.contextTokens === null && contextTokens !== null;
          const shouldFillMaxOutput =
            existingModel.maxOutputTokens === null && maxOutputTokens !== null;
          const shouldFillDescription =
            (!existingModel.description || existingModel.description.trim().length === 0) &&
            description !== null;

          if (shouldFillContext || shouldFillMaxOutput || shouldFillDescription) {
            const patch: Partial<{
              contextTokens: number;
              maxOutputTokens: number;
              description: string;
            }> = {};
            if (shouldFillContext) {
              patch.contextTokens = contextTokens;
            }
            if (shouldFillMaxOutput) {
              patch.maxOutputTokens = maxOutputTokens;
            }
            if (shouldFillDescription) {
              patch.description = description;
            }
            await txDb.update(models).set(patch).where(eq(models.id, existingModel.id));
            existingModel.contextTokens = patch.contextTokens ?? existingModel.contextTokens;
            existingModel.maxOutputTokens = patch.maxOutputTokens ?? existingModel.maxOutputTokens;
            existingModel.description = patch.description ?? existingModel.description;
            autoFilledSpecs += 1;
          }
        }

        if (inputPerMtok !== null || outputPerMtok !== null || cachedInputPerMtok !== null) {
          const activePrice = activePriceByModelId.get(existingModelId);

          const changed =
            !activePrice ||
            !areNullablePricesEqual(activePrice.inputPerMtok, inputPerMtok) ||
            !areNullablePricesEqual(activePrice.outputPerMtok, outputPerMtok) ||
            !areNullablePricesEqual(activePrice.cachedInputPerMtok, cachedInputPerMtok);

          if (!changed) {
            unchangedPriceModelIds.push(existingModelId);
          }

          if (changed) {
            const currentPair = activePrice
              ? {
                  inputPerMtok: parseNullablePriceNumber(activePrice.inputPerMtok),
                  outputPerMtok: parseNullablePriceNumber(activePrice.outputPerMtok),
                  cachedInputPerMtok: parseNullablePriceNumber(activePrice.cachedInputPerMtok),
                }
              : null;
            const nextInNum = parseNullablePriceNumber(inputPerMtok);
            const nextOutNum = parseNullablePriceNumber(outputPerMtok);
            const nextCachedNum = parseNullablePriceNumber(cachedInputPerMtok);
            const nextPair = {
              inputPerMtok: nextInNum,
              outputPerMtok: nextOutNum,
              cachedInputPerMtok: nextCachedNum,
            };

            if (isSafeAutoPriceChange(currentPair, nextPair)) {
              priceCloseModelIds.push(existingModelId);

              newPriceInserts.push({
                modelId: existingModelId,
                inputPerMtok,
                outputPerMtok,
                cachedInputPerMtok,
                notes: "verified: openrouter-sync",
                isPreferred: true,
                effectiveFrom: now,
                effectiveTo: null,
                lastCheckedAt: now,
                sourceId: orSourceId,
              });

              pendingSnapshotMetaByModelId.set(existingModelId, {
                previousPriceId: activePrice?.id ?? null,
                previousEffectiveTo: activePrice?.effectiveTo ?? null,
                slug,
                name: displayName,
                previous: currentPair,
                next: nextPair,
              });

              const hasInOutChange =
                currentPair === null ||
                currentPair.inputPerMtok !== nextPair.inputPerMtok ||
                currentPair.outputPerMtok !== nextPair.outputPerMtok;

              if (hasInOutChange) {
                const deltaText =
                  currentPair?.inputPerMtok != null &&
                  currentPair.outputPerMtok != null &&
                  nextPair.inputPerMtok !== null &&
                  nextPair.outputPerMtok !== null
                    ? `: ${formatPrice(currentPair.inputPerMtok)} / ${formatPrice(currentPair.outputPerMtok)} → ${formatPrice(nextPair.inputPerMtok)} / ${formatPrice(nextPair.outputPerMtok)}`
                    : "";

                changelogInserts.push({
                  modelId: existingModelId,
                  kind: "price",
                  summary: `Auto-updated pricing for ${displayName}${deltaText} (OpenRouter)`,
                  happenedAt: now,
                });
              }

              auditLogInserts.push({
                actorGithubId: "auto-sync",
                action: "auto_approve_price",
                targetType: "model",
                targetId: String(existingModelId),
                details: { slug, previous: currentPair, next: nextPair, source: "OpenRouter" },
              });

              autoUpdatedPrices += 1;
            } else if (!pendingKeys.has(`price:${slug}`)) {
              pendingKeys.add(`price:${slug}`);
              pendingStagingInserts.push({
                entity: "price",
                entityId: existingModelId,
                payload: {
                  slug,
                  name: displayName,
                  inputPerMtok,
                  outputPerMtok,
                  cachedInputPerMtok,
                  reason: "price_jump_guardrail",
                  sourceUrl: OPENROUTER_SOURCE_URL,
                  sourcePublisher: "OpenRouter",
                  fetchedAt: now.toISOString(),
                },
                sourceId: orSourceId,
                confidence: "0.750",
                state: "pending",
              });
              stagedPrices += 1;
            }
          }
        }

        const rawExpiration =
          typeof model.expiration_date === "string"
            ? stripControlChars(model.expiration_date).trim().slice(0, 64)
            : "";
        if (rawExpiration && existingModel?.status === "active") {
          const releaseIso = existingModel.releasedAt
            ? existingModel.releasedAt.toISOString().slice(0, 10)
            : (releasedAt?.slice(0, 10) ?? null);
          if (!isPlausibleDeprecationDate(rawExpiration, releaseIso)) {
            warnings.push(
              `Ignored implausible deprecation date "${rawExpiration}" for ${slug} (released ${releaseIso ?? "unknown"})`,
            );
          } else {
            const existingDeprecations = deprecationSummariesByModelId.get(existingModelId) ?? [];
            const alreadyLogged = existingDeprecations.some((summary) =>
              summary.includes(rawExpiration),
            );
            if (!alreadyLogged) {
              const summary = `OpenRouter scheduled deprecation for ${displayName} on ${rawExpiration}`;
              changelogInserts.push({
                modelId: existingModelId,
                kind: "deprecation",
                summary,
                happenedAt: now,
              });
              existingDeprecations.push(summary);
              deprecationSummariesByModelId.set(existingModelId, existingDeprecations);
              recordedDeprecations += 1;
              warnings.push(`Deprecation notice recorded for ${slug} (${rawExpiration})`);
            }
          }
        }

        if (aaScores) {
          handledAaSlugs.add(slug);
          if (
            stageAaScoreIfChanged({
              modelId: existingModelId,
              slug,
              name: displayName,
              aaScores,
              aaBySlugMatch,
            })
          ) {
            stagedScores += 1;
          }
        }
      }

      // Match AA metrics against existing catalog models outside the OpenRouter slice
      if (aaModels.length > 0) {
        for (const existing of existingModels) {
          if (handledAaSlugs.has(existing.slug)) continue;
          const aaBySlugMatch = aaBySlug.get(existing.slug);
          const aaByNameMatch = aaByNormName.get(normalizeMatchKey(existing.name));
          const aaMatch = aaBySlugMatch ?? aaByNameMatch;
          if (!aaMatch || (!aaMatch.evaluations && !aaMatch.performance_v3)) continue;

          aaMatched += 1;

          const aaScores: AaScoreSnapshot = {
            intelligenceIndex: aaMatch.evaluations?.artificial_analysis_intelligence_index ?? null,
            codingIndex: aaMatch.evaluations?.artificial_analysis_coding_index ?? null,
            agenticIndex: aaMatch.evaluations?.artificial_analysis_agentic_index ?? null,
            outputTokensPerSec: aaMatch.performance_v3?.mean_output_tokens_per_second ?? null,
            ttftSeconds: aaMatch.performance_v3?.mean_time_to_first_token_seconds ?? null,
            aaVersion,
            measuredAt: aaMatch.release_date ?? now.toISOString(),
          };

          if (
            stageAaScoreIfChanged({
              modelId: existing.id,
              slug: existing.slug,
              name: existing.name,
              aaScores,
              aaBySlugMatch,
            })
          ) {
            stagedScores += 1;
          }
        }
      }

      // Close prior active prices BEFORE inserting new prices for those models.
      if (priceCloseModelIds.length > 0) {
        await txDb
          .update(prices)
          .set({ effectiveTo: now })
          .where(and(inArray(prices.modelId, priceCloseModelIds), isNull(prices.effectiveTo)));
      }
      if (newPriceInserts.length > 0) {
        const insertPricesQuery = txDb.insert(prices).values(newPriceInserts);
        const insertedPrices =
          typeof (insertPricesQuery as { returning?: unknown }).returning === "function"
            ? await (
                insertPricesQuery as {
                  returning: (cols: {
                    id: typeof prices.id;
                    modelId: typeof prices.modelId;
                  }) => Promise<Array<{ id: number; modelId: number }>>;
                }
              ).returning({ id: prices.id, modelId: prices.modelId })
            : (await insertPricesQuery, [] as Array<{ id: number; modelId: number }>);

        const snapshotInserts: Array<typeof publishSnapshots.$inferInsert> = [];
        for (const inserted of insertedPrices) {
          const meta = pendingSnapshotMetaByModelId.get(inserted.modelId);
          if (!meta) continue;
          snapshotInserts.push({
            stagingChangeId: null,
            modelId: inserted.modelId,
            previousPriceId: meta.previousPriceId,
            previousEffectiveTo: meta.previousEffectiveTo,
            newPriceId: inserted.id,
            changelogId: null,
            snapshotData: {
              slug: meta.slug,
              name: meta.name,
              source: "OpenRouter",
              previous: meta.previous,
              next: meta.next,
            },
            createdBy: "auto-sync",
          });
        }
        if (snapshotInserts.length > 0) {
          await txDb.insert(publishSnapshots).values(snapshotInserts);
        }
      }
      if (unchangedPriceModelIds.length > 0) {
        await txDb
          .update(prices)
          .set({ lastCheckedAt: now })
          .where(and(inArray(prices.modelId, unchangedPriceModelIds), isNull(prices.effectiveTo)));
      }
      if (changelogInserts.length > 0) {
        await txDb.insert(changelog).values(changelogInserts);
      }
      if (auditLogInserts.length > 0) {
        await txDb.insert(auditLog).values(auditLogInserts);
      }
      if (pendingStagingInserts.length > 0) {
        await txDb.insert(stagingChanges).values(pendingStagingInserts);
      }
    });
  } catch (err) {
    if (!(err instanceof SyncAlreadyRunningError)) {
      await recordSyncRun({
        source: sourceMode,
        trigger,
        status: "failed",
        startedAt: now,
        finishedAt: new Date(),
        droppedRows: droppedOpenRouter + droppedAa,
        warnings,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
    throw err;
  } finally {
    await client.end();
  }

  await recordSyncRun({
    source: sourceMode,
    trigger,
    status: warnings.length > 0 ? "partial" : "succeeded",
    startedAt: now,
    finishedAt: new Date(),
    autoPublishedModels,
    autoUpdatedPrices,
    autoFilledSpecs,
    stagedModels,
    stagedPrices,
    stagedScores,
    droppedRows: droppedOpenRouter + droppedAa,
    warnings,
  });

  let revalidated = false;
  if (
    autoPublishedModels > 0 ||
    autoUpdatedPrices > 0 ||
    autoFilledSpecs > 0 ||
    recordedDeprecations > 0
  ) {
    try {
      revalidateTag(MODELS_PUBLIC_TAG, IMMEDIATE_REVALIDATE_PROFILE);
      revalidated = true;
    } catch {
      // No incremental cache in unit-test environment
    }
  }

  return {
    stagedModels,
    autoPublishedModels,
    stagedPrices,
    stagedScores,
    autoUpdatedPrices,
    autoFilledSpecs,
    aaMatched,
    aaVersion,
    droppedOpenRouter,
    droppedAa,
    warnings,
    revalidated,
    syncedAt: now.toISOString(),
  };
}
