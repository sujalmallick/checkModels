import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { createDbClient, type DbClient } from "@/lib/db";
import { auditLog, changelog, models, prices, sources, stagingChanges } from "@/lib/db/schema";
import { stripControlChars, validateIngestionUrl } from "@/lib/security/sanitize";

export const MAX_AUTO_PRICE_RATIO = 3;

/**
 * Pure guardrail deciding whether an OpenRouter price update for an existing model
 * is safe to auto-publish (append-only) or must be staged for manual review.
 */
export function isSafeAutoPriceChange(
  current: { inputPerMtok: number | null; outputPerMtok: number | null } | null,
  next: { inputPerMtok: number | null; outputPerMtok: number | null },
): boolean {
  const nextIn = next.inputPerMtok;
  const nextOut = next.outputPerMtok;
  if (nextIn === null && nextOut === null) return false;

  for (const val of [nextIn, nextOut]) {
    if (val !== null && (!Number.isFinite(val) || val <= 0)) {
      return false;
    }
  }

  if (!current) return true;

  const pairs: Array<[number | null, number | null]> = [
    [current.inputPerMtok, nextIn],
    [current.outputPerMtok, nextOut],
  ];
  for (const [oldVal, newVal] of pairs) {
    if (oldVal !== null && oldVal > 0 && newVal !== null && newVal > 0) {
      const ratio = Math.max(newVal / oldVal, oldVal / newVal);
      if (ratio > MAX_AUTO_PRICE_RATIO) return false;
    }
  }

  return true;
}

const SYNC_ALLOWED_HOSTS = new Set<string>(["openrouter.ai", "artificialanalysis.ai"]);
const SYNC_FETCH_TIMEOUT_MS = 15_000;
const MAX_SYNC_RESPONSE_BYTES = 15 * 1024 * 1024;

export const OpenRouterModelSchema = z
  .object({
    id: z.string().min(1).max(200),
    canonical_slug: z.string().max(200).optional(),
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

export function parseOpenRouterPayload(raw: unknown): OpenRouterModel[] {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { data?: unknown }).data)) {
    throw new Error("OpenRouter API payload missing data array");
  }
  const valid: OpenRouterModel[] = [];
  for (const item of (raw as { data: unknown[] }).data) {
    const parsed = OpenRouterModelSchema.safeParse(item);
    if (parsed.success) valid.push(parsed.data);
  }
  return valid;
}

export function parseArtificialAnalysisPayload(raw: unknown): {
  models: AaModel[];
  version: string;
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
  return { models: valid, version };
}

export interface LiveSyncResult {
  stagedModels: number;
  stagedPrices: number;
  stagedScores: number;
  autoUpdatedPrices: number;
  autoFilledSpecs: number;
  aaMatched: number;
  aaVersion: string | null;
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
};

const MAX_MODELS_PER_COMPANY = 5;
const OPENROUTER_SOURCE_URL = "https://openrouter.ai/api/v1/models";
const AA_SOURCE_URL = "https://artificialanalysis.ai/api/v2/language/models/free";

function toPerMtokString(perTokenRaw: string | undefined): string | null {
  if (!perTokenRaw) return null;
  const parsed = Number(perTokenRaw);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const perMtok = Math.round(parsed * 1_000_000 * 1_000_000) / 1_000_000;
  return perMtok.toString();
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

async function findSourceId(db: DbClient, url: string): Promise<number | null> {
  const existing = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.url, url))
    .limit(1);
  if (existing[0]) return existing[0].id;
  const anySource = await db.select({ id: sources.id }).from(sources).limit(1);
  return anySource[0]?.id ?? null;
}

async function hasPendingStagingChange(
  db: DbClient,
  entity: string,
  slug: string,
): Promise<boolean> {
  const existing = await db
    .select({ id: stagingChanges.id })
    .from(stagingChanges)
    .where(
      and(
        eq(stagingChanges.entity, entity),
        eq(stagingChanges.state, "pending"),
        sql`${stagingChanges.payload}->>'slug' = ${slug}`,
      ),
    )
    .limit(1);
  return Boolean(existing[0]);
}

async function fetchJsonBounded(
  urlString: string,
  headers: Record<string, string>,
): Promise<unknown> {
  const safeUrl = validateIngestionUrl(urlString, SYNC_ALLOWED_HOSTS);
  const res = await fetch(safeUrl.toString(), {
    headers,
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(SYNC_FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Sync API ${safeUrl.hostname} failed with HTTP ${res.status}`);
  }
  const contentLength = Number(res.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_SYNC_RESPONSE_BYTES) {
    throw new Error(`Sync API ${safeUrl.hostname} exceeded max response size`);
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > MAX_SYNC_RESPONSE_BYTES) {
    throw new Error(`Sync API ${safeUrl.hostname} body exceeded max response size`);
  }
  return JSON.parse(text) as unknown;
}

async function fetchOpenRouterModels(): Promise<OpenRouterModel[]> {
  const json = await fetchJsonBounded(OPENROUTER_SOURCE_URL, {
    Accept: "application/json",
    "User-Agent": "checkModelsSync/1.0",
  });
  return parseOpenRouterPayload(json);
}

async function fetchArtificialAnalysisModels(apiKey: string): Promise<{
  models: AaModel[];
  version: string;
}> {
  const json = await fetchJsonBounded(AA_SOURCE_URL, {
    Accept: "application/json",
    "User-Agent": "checkModelsSync/1.0",
    "x-api-key": apiKey,
  });
  return parseArtificialAnalysisPayload(json);
}

function selectTrackedOpenRouterModels(allModels: OpenRouterModel[]): Array<{
  companyMeta: (typeof TRACKED_COMPANIES)[string];
  model: OpenRouterModel;
}> {
  const byCompany = new Map<string, OpenRouterModel[]>();

  for (const m of allModels) {
    if (!m.id || m.id.includes(":")) continue;
    const [prefix] = m.id.split("/");
    const companyMeta = prefix ? TRACKED_COMPANIES[prefix] : undefined;
    if (!companyMeta) continue;

    const list = byCompany.get(companyMeta.slug) ?? [];
    list.push(m);
    byCompany.set(companyMeta.slug, list);
  }

  const selected: Array<{
    companyMeta: (typeof TRACKED_COMPANIES)[string];
    model: OpenRouterModel;
  }> = [];

  for (const companyMeta of Object.values(TRACKED_COMPANIES)) {
    const list = byCompany.get(companyMeta.slug) ?? [];
    list.sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
    for (const model of list.slice(0, MAX_MODELS_PER_COMPANY)) {
      selected.push({ companyMeta, model });
    }
  }

  return selected;
}

/**
 * Hybrid sync:
 * - Auto-publishes safe, reversible updates for existing models:
 *   1) missing contextTokens / maxOutputTokens (only when currently null)
 *   2) OpenRouter price updates within the 3x sanity guardrail (append-only + audit_log)
 * - Stages everything else in staging_changes for manual review in /admin:
 *   1) new models
 *   2) unusual price swings (>3x or $0)
 *   3) Artificial Analysis scores (pending license confirmation)
 * Never overwrites curated fields (bestFor, descriptions, guides, tier, family, status).
 */
export async function syncLiveModels(): Promise<LiveSyncResult> {
  const now = new Date();
  const orModels = await fetchOpenRouterModels();
  const selected = selectTrackedOpenRouterModels(orModels);

  let aaModels: AaModel[] = [];
  let aaVersion: string | null = null;
  const aaKey = process.env.AA_API_KEY?.trim();
  if (aaKey) {
    const aaResult = await fetchArtificialAnalysisModels(aaKey);
    aaModels = aaResult.models;
    aaVersion = aaResult.version;
  }

  const aaByNormName = new Map<string, AaModel>();
  const aaBySlug = new Map<string, AaModel>();
  for (const aa of aaModels) {
    aaByNormName.set(normalizeMatchKey(aa.name), aa);
    aaBySlug.set(aa.slug.toLowerCase(), aa);
  }

  const { db, client } = createDbClient();
  try {
    const orSourceId = await findSourceId(db, OPENROUTER_SOURCE_URL);
    if (!orSourceId) {
      throw new Error("No source row found in sources table; seed initial sources first.");
    }
    let aaSourceId = await findSourceId(db, AA_SOURCE_URL);
    if (aaKey) {
      const [exactAaSource] = await db
        .select({ id: sources.id })
        .from(sources)
        .where(eq(sources.url, AA_SOURCE_URL))
        .limit(1);
      if (exactAaSource) {
        aaSourceId = exactAaSource.id;
      } else {
        const [insertedAaSource] = await db
          .insert(sources)
          .values({
            url: AA_SOURCE_URL,
            publisher: "Artificial Analysis",
            title: "Artificial Analysis Free Language Models API v2",
            fetchedAt: now,
          })
          .returning({ id: sources.id });
        if (insertedAaSource) aaSourceId = insertedAaSource.id;
      }
    }
    aaSourceId = aaSourceId ?? orSourceId;

    const existingModels = await db
      .select({
        id: models.id,
        slug: models.slug,
        name: models.name,
        contextTokens: models.contextTokens,
        maxOutputTokens: models.maxOutputTokens,
      })
      .from(models);
    const modelBySlug = new Map(existingModels.map((m) => [m.slug, m]));
    const handledAaSlugs = new Set<string>();

    let stagedModels = 0;
    let stagedPrices = 0;
    let stagedScores = 0;
    let autoUpdatedPrices = 0;
    let autoFilledSpecs = 0;
    let aaMatched = 0;

    for (const { companyMeta, model } of selected) {
      const slug = toModelSlug(model.id);
      const displayName = cleanDisplayName(model.name, companyMeta.name);
      const releasedAt = model.created ? new Date(model.created * 1000).toISOString() : null;
      const modalitiesIn = model.architecture?.input_modalities ?? ["text"];
      const modalitiesOut = model.architecture?.output_modalities ?? ["text"];
      const contextTokens =
        model.context_length && model.context_length > 0 ? model.context_length : null;
      const maxOutputTokens =
        model.top_provider?.max_completion_tokens && model.top_provider.max_completion_tokens > 0
          ? model.top_provider.max_completion_tokens
          : null;

      const inputPerMtok = toPerMtokString(model.pricing?.prompt);
      const outputPerMtok = toPerMtokString(model.pricing?.completion);
      const cachedInputPerMtok = toPerMtokString(model.pricing?.input_cache_read);

      const aaBySlugMatch = aaBySlug.get(slug);
      const aaByNameMatch = aaByNormName.get(normalizeMatchKey(displayName));
      const aaMatch = aaBySlugMatch ?? aaByNameMatch;
      if (aaMatch) aaMatched += 1;

      const aaScores =
        aaMatch && (aaMatch.evaluations || aaMatch.performance_v3)
          ? {
              intelligenceIndex: aaMatch.evaluations?.artificial_analysis_intelligence_index ?? null,
              codingIndex: aaMatch.evaluations?.artificial_analysis_coding_index ?? null,
              agenticIndex: aaMatch.evaluations?.artificial_analysis_agentic_index ?? null,
              outputTokensPerSec: aaMatch.performance_v3?.mean_output_tokens_per_second ?? null,
              ttftSeconds: aaMatch.performance_v3?.mean_time_to_first_token_seconds ?? null,
              aaVersion,
              measuredAt: aaMatch.release_date ?? now.toISOString(),
            }
          : null;

      const existingModel = modelBySlug.get(slug) ?? null;
      const existingModelId = existingModel?.id ?? null;

      if (!existingModelId) {
        const alreadyStaged = await hasPendingStagingChange(db, "model", slug);
        if (!alreadyStaged) {
          await db.insert(stagingChanges).values({
            entity: "model",
            entityId: null,
            payload: {
              slug,
              companySlug: companyMeta.slug,
              name: displayName,
              apiId: model.id,
              modalitiesIn,
              modalitiesOut,
              contextTokens,
              maxOutputTokens,
              openWeights: Boolean(model.is_open_weight),
              releasedAt,
              inputPerMtok,
              outputPerMtok,
              cachedInputPerMtok,
              aaScores,
              sourceUrl: OPENROUTER_SOURCE_URL,
              sourcePublisher: "OpenRouter",
              fetchedAt: now.toISOString(),
            },
            sourceId: orSourceId,
            confidence: "0.850",
            state: "pending",
          });
          stagedModels += 1;
        }
        continue;
      }

      // Auto-fill missing contextTokens / maxOutputTokens ONLY when currently null
      if (
        existingModel &&
        ((existingModel.contextTokens === null && contextTokens !== null) ||
          (existingModel.maxOutputTokens === null && maxOutputTokens !== null))
      ) {
        const patch: Partial<{ contextTokens: number; maxOutputTokens: number }> = {};
        if (existingModel.contextTokens === null && contextTokens !== null) {
          patch.contextTokens = contextTokens;
        }
        if (existingModel.maxOutputTokens === null && maxOutputTokens !== null) {
          patch.maxOutputTokens = maxOutputTokens;
        }
        await db.update(models).set(patch).where(eq(models.id, existingModel.id));
        autoFilledSpecs += 1;
      }

      if (inputPerMtok !== null || outputPerMtok !== null) {
        const activePrice = await db
          .select({
            inputPerMtok: prices.inputPerMtok,
            outputPerMtok: prices.outputPerMtok,
          })
          .from(prices)
          .where(and(eq(prices.modelId, existingModelId), isNull(prices.effectiveTo)))
          .limit(1);

        const changed =
          !activePrice[0] ||
          Number(activePrice[0].inputPerMtok ?? -1) !== Number(inputPerMtok ?? -1) ||
          Number(activePrice[0].outputPerMtok ?? -1) !== Number(outputPerMtok ?? -1);

        if (changed) {
          const currentPair = activePrice[0]
            ? {
                inputPerMtok:
                  activePrice[0].inputPerMtok !== null
                    ? Number(activePrice[0].inputPerMtok)
                    : null,
                outputPerMtok:
                  activePrice[0].outputPerMtok !== null
                    ? Number(activePrice[0].outputPerMtok)
                    : null,
              }
            : null;
          const nextPair = {
            inputPerMtok: inputPerMtok !== null ? Number(inputPerMtok) : null,
            outputPerMtok: outputPerMtok !== null ? Number(outputPerMtok) : null,
          };

          if (isSafeAutoPriceChange(currentPair, nextPair)) {
            await db
              .update(prices)
              .set({ effectiveTo: now })
              .where(and(eq(prices.modelId, existingModelId), isNull(prices.effectiveTo)));

            await db.insert(prices).values({
              modelId: existingModelId,
              inputPerMtok,
              outputPerMtok,
              cachedInputPerMtok,
              isPreferred: true,
              effectiveFrom: now,
              effectiveTo: null,
              sourceId: orSourceId,
            });

            const deltaText =
              currentPair?.inputPerMtok != null &&
              currentPair.outputPerMtok != null &&
              nextPair.inputPerMtok !== null &&
              nextPair.outputPerMtok !== null
                ? `: $${currentPair.inputPerMtok} / $${currentPair.outputPerMtok} → $${nextPair.inputPerMtok} / $${nextPair.outputPerMtok}`
                : "";

            await db.insert(changelog).values({
              modelId: existingModelId,
              kind: "price",
              summary: `Auto-updated pricing for ${displayName}${deltaText} (OpenRouter)`,
              happenedAt: now,
            });

            await db.insert(auditLog).values({
              actorGithubId: "auto-sync",
              action: "auto_approve_price",
              targetType: "model",
              targetId: String(existingModelId),
              details: { slug, previous: currentPair, next: nextPair, source: "OpenRouter" },
            });

            autoUpdatedPrices += 1;
          } else if (!(await hasPendingStagingChange(db, "price", slug))) {
            await db.insert(stagingChanges).values({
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

      if (aaScores && !(await hasPendingStagingChange(db, "score", slug))) {
        handledAaSlugs.add(slug);
        await db.insert(stagingChanges).values({
          entity: "score",
          entityId: existingModelId,
          payload: {
            slug,
            name: displayName,
            aaScores,
            sourceUrl: AA_SOURCE_URL,
            sourcePublisher: "Artificial Analysis",
            fetchedAt: now.toISOString(),
          },
          sourceId: aaSourceId,
          confidence: aaBySlugMatch ? "0.900" : "0.750",
          state: "pending",
        });
        stagedScores += 1;
      }
    }

    // Match AA metrics against existing catalog models outside the top-5 recent OpenRouter slice
    if (aaModels.length > 0) {
      for (const existing of existingModels) {
        if (handledAaSlugs.has(existing.slug)) continue;
        const aaBySlugMatch = aaBySlug.get(existing.slug);
        const aaByNameMatch = aaByNormName.get(normalizeMatchKey(existing.name));
        const aaMatch = aaBySlugMatch ?? aaByNameMatch;
        if (!aaMatch || (!aaMatch.evaluations && !aaMatch.performance_v3)) continue;

        aaMatched += 1;
        if (await hasPendingStagingChange(db, "score", existing.slug)) continue;

        const aaScores = {
          intelligenceIndex: aaMatch.evaluations?.artificial_analysis_intelligence_index ?? null,
          codingIndex: aaMatch.evaluations?.artificial_analysis_coding_index ?? null,
          agenticIndex: aaMatch.evaluations?.artificial_analysis_agentic_index ?? null,
          outputTokensPerSec: aaMatch.performance_v3?.mean_output_tokens_per_second ?? null,
          ttftSeconds: aaMatch.performance_v3?.mean_time_to_first_token_seconds ?? null,
          aaVersion,
          measuredAt: aaMatch.release_date ?? now.toISOString(),
        };

        await db.insert(stagingChanges).values({
          entity: "score",
          entityId: existing.id,
          payload: {
            slug: existing.slug,
            name: existing.name,
            aaScores,
            sourceUrl: AA_SOURCE_URL,
            sourcePublisher: "Artificial Analysis",
            fetchedAt: now.toISOString(),
          },
          sourceId: aaSourceId,
          confidence: aaBySlugMatch ? "0.900" : "0.750",
          state: "pending",
        });
        stagedScores += 1;
      }
    }

    return {
      stagedModels,
      stagedPrices,
      stagedScores,
      autoUpdatedPrices,
      autoFilledSpecs,
      aaMatched,
      aaVersion,
      syncedAt: now.toISOString(),
    };
  } finally {
    await client.end();
  }
}
