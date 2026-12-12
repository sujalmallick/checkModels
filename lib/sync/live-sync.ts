import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { createDbClient, type DbClient } from "@/lib/db";
import { benchmarks, companies, models, prices, scores, sources } from "@/lib/db/schema";
import { stripControlChars, validateIngestionUrl } from "@/lib/security/sanitize";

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
  modelsSynced: number;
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
};

const MAX_MODELS_PER_COMPANY = 5;
const SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
const OPENROUTER_SOURCE_URL = "https://openrouter.ai/api/v1/models";
const AA_SOURCE_URL = "https://artificialanalysis.ai/api/v2/language/models/free";

let lastSyncAttemptMs = 0;
let syncInFlight: Promise<LiveSyncResult | null> | null = null;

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

async function upsertSource(
  db: DbClient,
  url: string,
  publisher: string,
  title: string,
  fetchedAt: Date,
): Promise<number> {
  const existing = await db
    .select({ id: sources.id })
    .from(sources)
    .where(and(eq(sources.url, url), eq(sources.publisher, publisher)))
    .limit(1);

  if (existing[0]) {
    await db.update(sources).set({ fetchedAt }).where(eq(sources.id, existing[0].id));
    return existing[0].id;
  }

  const [inserted] = await db
    .insert(sources)
    .values({ url, publisher, title, fetchedAt })
    .returning({ id: sources.id });

  if (!inserted) throw new Error(`Failed to insert source: ${url}`);
  return inserted.id;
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
 * Fetches latest models from OpenRouter and benchmarks from Artificial Analysis
 * (when AA_API_KEY is configured) and upserts them into Postgres.
 */
export async function syncLiveModels(options?: {
  replace?: boolean;
  revalidate?: boolean;
}): Promise<LiveSyncResult> {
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
    if (options?.replace) {
      await db.execute(
        sql`TRUNCATE TABLE prices, scores, model_use_cases, changelog, models RESTART IDENTITY CASCADE`,
      );
    }

    const orSourceId = await upsertSource(
      db,
      OPENROUTER_SOURCE_URL,
      "OpenRouter",
      "OpenRouter Live Models Directory",
      now,
    );

    const aaSourceId = aaModels.length
      ? await upsertSource(
          db,
          AA_SOURCE_URL,
          "Artificial Analysis",
          "Artificial Analysis Language Models API",
          now,
        )
      : null;

    const benchmarkDefs = [
      {
        slug: "aa-intelligence-index",
        name: "Artificial Analysis Intelligence Index",
        publisher: "Artificial Analysis",
        kind: "independent" as const,
        url: "https://artificialanalysis.ai",
        description: `Composite intelligence evaluation (${aaVersion ?? "v3.0"}).`,
      },
      {
        slug: "aa-coding-index",
        name: "Artificial Analysis Coding Index",
        publisher: "Artificial Analysis",
        kind: "independent" as const,
        url: "https://artificialanalysis.ai",
        description: "Coding capability index from Artificial Analysis.",
      },
      {
        slug: "aa-agentic-index",
        name: "Artificial Analysis Agentic Index",
        publisher: "Artificial Analysis",
        kind: "independent" as const,
        url: "https://artificialanalysis.ai",
        description: "Agentic tool-use and workflow index from Artificial Analysis.",
      },
    ];

    const benchmarkIdBySlug = new Map<string, number>();
    if (aaSourceId) {
      for (const b of benchmarkDefs) {
        const [row] = await db
          .insert(benchmarks)
          .values(b)
          .onConflictDoUpdate({
            target: benchmarks.slug,
            set: { name: b.name, description: b.description },
          })
          .returning({ id: benchmarks.id });
        if (row) benchmarkIdBySlug.set(b.slug, row.id);
      }
    }

    const companyIdBySlug = new Map<string, number>();
    for (const comp of Object.values(TRACKED_COMPANIES)) {
      const [row] = await db
        .insert(companies)
        .values(comp)
        .onConflictDoUpdate({
          target: companies.slug,
          set: {
            name: comp.name,
            website: comp.website,
            blurb: comp.blurb,
            sortOrder: comp.sortOrder,
          },
        })
        .returning({ id: companies.id });
      if (row) companyIdBySlug.set(comp.slug, row.id);
    }

    let aaMatched = 0;
    for (const { companyMeta, model } of selected) {
      const companyId = companyIdBySlug.get(companyMeta.slug);
      if (!companyId) continue;

      const slug = toModelSlug(model.id);
      const displayName = cleanDisplayName(model.name, companyMeta.name);
      const releasedAt = model.created ? new Date(model.created * 1000) : null;
      const modalitiesIn = model.architecture?.input_modalities ?? ["text"];
      const modalitiesOut = model.architecture?.output_modalities ?? ["text"];
      const contextTokens =
        model.context_length && model.context_length > 0 ? model.context_length : null;
      const maxOutputTokens =
        model.top_provider?.max_completion_tokens && model.top_provider.max_completion_tokens > 0
          ? model.top_provider.max_completion_tokens
          : null;
      const rawDesc = model.description ? stripControlChars(model.description).trim() : "";
      const description = rawDesc || null;
      const bestFor = description ? description.split(/[.!?]\s/)[0]?.slice(0, 140) || null : null;

      const [modelRow] = await db
        .insert(models)
        .values({
          companyId,
          slug,
          name: displayName,
          family: displayName.split(" ").slice(0, 2).join(" "),
          apiId: model.id,
          tier: "Live",
          modalitiesIn,
          modalitiesOut,
          contextTokens,
          maxOutputTokens,
          openWeights: Boolean(model.is_open_weight),
          license: null,
          releasedAt,
          status: "active",
          bestFor,
          description,
        })
        .onConflictDoUpdate({
          target: models.slug,
          set: {
            companyId,
            name: displayName,
            apiId: model.id,
            modalitiesIn,
            modalitiesOut,
            contextTokens,
            maxOutputTokens,
            openWeights: Boolean(model.is_open_weight),
            releasedAt,
            status: "active",
            bestFor,
            description,
          },
        })
        .returning({ id: models.id });

      if (!modelRow) continue;

      const inputPerMtok = toPerMtokString(model.pricing?.prompt);
      const outputPerMtok = toPerMtokString(model.pricing?.completion);
      const cachedInputPerMtok = toPerMtokString(model.pricing?.input_cache_read);

      if (inputPerMtok !== null || outputPerMtok !== null) {
        const existingPrice = await db
          .select({ id: prices.id })
          .from(prices)
          .where(and(eq(prices.modelId, modelRow.id), isNull(prices.effectiveTo)))
          .limit(1);

        if (existingPrice[0]) {
          await db
            .update(prices)
            .set({
              inputPerMtok,
              outputPerMtok,
              cachedInputPerMtok,
              effectiveFrom: now,
              sourceId: orSourceId,
            })
            .where(eq(prices.id, existingPrice[0].id));
        } else {
          await db.insert(prices).values({
            modelId: modelRow.id,
            inputPerMtok,
            outputPerMtok,
            cachedInputPerMtok,
            isPreferred: true,
            effectiveFrom: now,
            effectiveTo: null,
            sourceId: orSourceId,
          });
        }
      }

      if (aaSourceId) {
        const aaMatch =
          aaBySlug.get(slug) ?? aaByNormName.get(normalizeMatchKey(displayName)) ?? undefined;

        if (aaMatch?.evaluations) {
          aaMatched += 1;
          const evalPairs: Array<[string, number | null | undefined]> = [
            ["aa-intelligence-index", aaMatch.evaluations.artificial_analysis_intelligence_index],
            ["aa-coding-index", aaMatch.evaluations.artificial_analysis_coding_index],
            ["aa-agentic-index", aaMatch.evaluations.artificial_analysis_agentic_index],
          ];

          for (const [benchSlug, val] of evalPairs) {
            if (val === null || val === undefined) continue;
            const benchmarkId = benchmarkIdBySlug.get(benchSlug);
            if (!benchmarkId) continue;

            const existingScore = await db
              .select({ id: scores.id })
              .from(scores)
              .where(and(eq(scores.modelId, modelRow.id), eq(scores.benchmarkId, benchmarkId)))
              .limit(1);

            const measuredAt = aaMatch.release_date ? new Date(aaMatch.release_date) : now;
            if (existingScore[0]) {
              await db
                .update(scores)
                .set({
                  valueText: val.toString(),
                  valueNum: val.toString(),
                  measuredAt,
                  sourceId: aaSourceId,
                })
                .where(eq(scores.id, existingScore[0].id));
            } else {
              await db.insert(scores).values({
                modelId: modelRow.id,
                benchmarkId,
                valueText: val.toString(),
                valueNum: val.toString(),
                unit: "index",
                isPreferred: true,
                measuredAt,
                sourceId: aaSourceId,
              });
            }
          }
        }
      }
    }

    if (options?.revalidate) {
      revalidateTag(MODELS_PUBLIC_TAG, "max");
    }

    return {
      modelsSynced: selected.length,
      aaMatched,
      aaVersion,
      syncedAt: now.toISOString(),
    };
  } finally {
    await client.end();
  }
}

/**
 * Triggers a non-blocking background sync at most once every 6 hours when
 * the app serves requests (skipped during `next build` static generation).
 */
export function maybeTriggerBackgroundSync(): void {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl || dbUrl.includes("replace-with")) return;

  const nowMs = Date.now();
  if (syncInFlight || nowMs - lastSyncAttemptMs < SYNC_INTERVAL_MS) return;

  lastSyncAttemptMs = nowMs;
  syncInFlight = (async () => {
    const { db, client } = createDbClient();
    let isStale = true;
    try {
      const latest = await db
        .select({ fetchedAt: sources.fetchedAt })
        .from(sources)
        .where(eq(sources.url, OPENROUTER_SOURCE_URL))
        .orderBy(desc(sources.fetchedAt))
        .limit(1);

      if (latest[0]) {
        isStale = Date.now() - latest[0].fetchedAt.getTime() >= SYNC_INTERVAL_MS;
      }
    } finally {
      await client.end();
    }

    if (!isStale) return null;
    return syncLiveModels({ revalidate: true });
  })()
    .catch((err: unknown) => {
      console.error("Background live model sync failed:", err);
      return null;
    })
    .finally(() => {
      syncInFlight = null;
    });
}
