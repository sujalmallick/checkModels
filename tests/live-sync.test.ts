import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as cronSyncGet } from "@/app/api/cron/sync/route";
import { POST as revalidatePost } from "@/app/api/revalidate/route";
import * as dbModule from "@/lib/db";
import * as rollbackModule from "@/lib/db/rollback";
import {
  auditLog,
  benchmarks,
  changelog,
  companies,
  models,
  prices,
  scores,
  sources,
  stagingChanges,
} from "@/lib/db/schema";
import {
  MAX_MODELS_PER_COMPANY,
  areAaScoresUnchanged,
  inferModelFamily,
  isSafeAutoPriceChange,
  parseArtificialAnalysisPayload,
  parseOpenRouterPayload,
  selectTrackedOpenRouterModels,
  syncLiveModels,
} from "@/lib/sync/live-sync";

const stagingReviewMocks = vi.hoisted(() => ({
  txUpdateCalls: [] as Array<{ table: unknown; values: Record<string, unknown> }>,
  txInsertCalls: [] as Array<{ table: unknown; values: Record<string, unknown> }>,
  stagedRow: null as Record<string, unknown> | null,
}));

vi.mock("@neondatabase/serverless", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@neondatabase/serverless")>();
  class MockPool {
    async end() {}
  }
  return { ...actual, Pool: MockPool };
});

vi.mock("drizzle-orm/neon-serverless", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm/neon-serverless")>();
  return {
    ...actual,
    drizzle: () => ({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const makeLimit = (rows: unknown[]) => ({
          limit: async () => rows,
          orderBy: () => ({ limit: async () => rows }),
        });
        const tx = {
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                if (table === stagingChanges) {
                  return makeLimit(
                    stagingReviewMocks.stagedRow ? [stagingReviewMocks.stagedRow] : [],
                  );
                }
                if (table === sources) {
                  return makeLimit([{ id: 10 }]);
                }
                if (table === prices) {
                  return makeLimit([{ inputPerMtok: "2", outputPerMtok: "10" }]);
                }
                if (table === benchmarks) {
                  return makeLimit([{ id: 77 }]);
                }
                return makeLimit([]);
              },
            }),
          }),
          update: (table: unknown) => ({
            set: (values: Record<string, unknown>) => ({
              where: () => {
                stagingReviewMocks.txUpdateCalls.push({ table, values });
                const returning = async () => {
                  if (table === stagingChanges) {
                    if (
                      stagingReviewMocks.stagedRow &&
                      stagingReviewMocks.stagedRow.state === "pending"
                    ) {
                      return [stagingReviewMocks.stagedRow];
                    }
                    return [];
                  }
                  return [];
                };
                return Object.assign(Promise.resolve([]), { returning });
              },
            }),
          }),
          insert: (table: unknown) => ({
            values: (values: Record<string, unknown>) => {
              stagingReviewMocks.txInsertCalls.push({ table, values });
              const ret = {
                returning: async () => [{ id: 101 }],
              };
              return Object.assign(Promise.resolve(ret), ret);
            },
          }),
        };
        return fn(tx);
      },
    }),
  };
});

import { approveStagedChange } from "@/lib/db/staging-review";

describe("live-sync payload validation", () => {
  it("parses valid OpenRouter models with extra fields and skips malformed rows", () => {
    const payload = {
      data: [
        {
          id: "anthropic/claude-sonnet-4",
          name: "Anthropic: Claude Sonnet 4",
          context_length: 200000,
          expiration_date: "2027-03-01",
          pricing: { prompt: "0.000003", completion: "0.000015" },
          future_field_ignored: { nested: true },
        },
        {
          id: "meta/muse-spark",
          name: "Meta: Muse Spark",
          expiration_date: null,
        },
        {
          // malformed: missing name
          id: "openai/bad-row",
        },
      ],
    };
    const parsed = parseOpenRouterPayload(payload);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.id).toBe("anthropic/claude-sonnet-4");
    expect(parsed[0]?.expiration_date).toBe("2027-03-01");
    expect(parsed[1]?.expiration_date).toBeNull();
  });

  it("throws when OpenRouter payload is missing data array", () => {
    expect(() => parseOpenRouterPayload({ error: "bad" })).toThrow(/missing data array/i);
  });

  it("parses Artificial Analysis models, sanitizes version, and skips bad rows", () => {
    const payload = {
      intelligence_index_version: "v3.1\u0007",
      data: [
        {
          id: "aa-1",
          name: "Claude Sonnet 4",
          slug: "claude-4-sonnet",
          evaluations: {
            artificial_analysis_intelligence_index: 67,
            artificial_analysis_coding_index: 71,
          },
          performance_v3: {
            mean_output_tokens_per_second: 112.4,
            mean_time_to_first_token_seconds: 0.42,
          },
          extra_metric: 42,
        },
        { id: 123, name: null },
      ],
    };
    const parsed = parseArtificialAnalysisPayload(payload);
    expect(parsed.version).toBe("v3.1");
    expect(parsed.models).toHaveLength(1);
    expect(parsed.models[0]?.slug).toBe("claude-4-sonnet");
    expect(parsed.models[0]?.performance_v3?.mean_output_tokens_per_second).toBe(112.4);
    expect(parsed.models[0]?.performance_v3?.mean_time_to_first_token_seconds).toBe(0.42);
  });

  it("rejects unauthorized requests to /api/cron/sync with 401", async () => {
    const prev = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "test-cron-secret-value";
    try {
      const req = new Request("http://localhost:3000/api/cron/sync", {
        headers: { authorization: "Bearer wrong-secret" },
      });
      const res = await cronSyncGet(req);
      expect(res.status).toBe(401);
    } finally {
      process.env.CRON_SECRET = prev;
    }
  });

  it("requires valid REVALIDATE_SECRET (>= 32 chars) on POST /api/revalidate", async () => {
    const prev = process.env.REVALIDATE_SECRET;
    try {
      process.env.REVALIDATE_SECRET = "too-short-secret";
      const shortRes = await revalidatePost(
        new Request("http://localhost:3000/api/revalidate", {
          method: "POST",
          headers: { authorization: "Bearer too-short-secret" },
        }),
      );
      expect(shortRes.status).toBe(401);

      const strongSecret = "test-revalidate-secret-value-1234567890";
      process.env.REVALIDATE_SECRET = strongSecret;
      const badReq = new Request("http://localhost:3000/api/revalidate", {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
      });
      const badRes = await revalidatePost(badReq);
      expect(badRes.status).toBe(401);

      const okReq = new Request("http://localhost:3000/api/revalidate", {
        method: "POST",
        headers: { authorization: `Bearer ${strongSecret}` },
      });
      const okRes = await revalidatePost(okReq);
      expect(okRes.status).toBe(200);
    } finally {
      process.env.REVALIDATE_SECRET = prev;
    }
  });

  it("enforces the 3x sanity guardrail for hybrid auto-published price updates", () => {
    // Missing current price: safe to fill
    expect(isSafeAutoPriceChange(null, { inputPerMtok: 2, outputPerMtok: 10 })).toBe(true);

    // Within 3x: safe to auto-publish
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 3, outputPerMtok: 15 },
        { inputPerMtok: 2, outputPerMtok: 10 },
      ),
    ).toBe(true);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 6 },
        { inputPerMtok: 6, outputPerMtok: 18 },
      ),
    ).toBe(true);

    // >3x jump or drop: stage for manual review
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 1, outputPerMtok: 5 },
        { inputPerMtok: 4, outputPerMtok: 5 },
      ),
    ).toBe(false);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 10, outputPerMtok: 30 },
        { inputPerMtok: 2, outputPerMtok: 30 },
      ),
    ).toBe(false);

    // Safe $0 / $0 free-model pricing when unpriced or already free
    expect(isSafeAutoPriceChange(null, { inputPerMtok: 0, outputPerMtok: 0 })).toBe(true);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: null, outputPerMtok: null },
        { inputPerMtok: 0, outputPerMtok: 0 },
      ),
    ).toBe(true);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 0, outputPerMtok: 0 },
        { inputPerMtok: 0, outputPerMtok: 0 },
      ),
    ).toBe(true);

    // Unexpected drop from paid (>0) to $0 or partial-zero: stage for review
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 1, outputPerMtok: 5 },
        { inputPerMtok: 0, outputPerMtok: 0 },
      ),
    ).toBe(false);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 0, outputPerMtok: 0 },
        { inputPerMtok: 1, outputPerMtok: 5 },
      ),
    ).toBe(false);
    expect(isSafeAutoPriceChange(null, { inputPerMtok: 0, outputPerMtok: 5 })).toBe(false);

    // Zero, negative, or non-finite values: never auto-publish
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 1, outputPerMtok: 5 },
        { inputPerMtok: 0, outputPerMtok: 5 },
      ),
    ).toBe(false);
    expect(isSafeAutoPriceChange(null, { inputPerMtok: -1, outputPerMtok: 5 })).toBe(false);
    expect(isSafeAutoPriceChange(null, { inputPerMtok: Number.NaN, outputPerMtok: 5 })).toBe(false);
    expect(
      isSafeAutoPriceChange(null, { inputPerMtok: Number.POSITIVE_INFINITY, outputPerMtok: 5 }),
    ).toBe(false);
    expect(isSafeAutoPriceChange(null, { inputPerMtok: null, outputPerMtok: null })).toBe(false);
  });
});

describe("OpenRouter catalog selection & AA deduplication", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("supports meta prefix, deduplicates by company slug, uses MAX_MODELS_PER_COMPANY = 15, and includes existing models outside top-15", () => {
    expect(MAX_MODELS_PER_COMPANY).toBe(15);

    const burstModels = Array.from({ length: 17 }, (_, i) => ({
      id: `openai/gpt-burst-${i + 1}`,
      name: `OpenAI: GPT Burst ${i + 1}`,
      created: 1000 + i,
    }));
    const burstSelected = selectTrackedOpenRouterModels(burstModels);
    expect(burstSelected).toHaveLength(15);
    expect(burstSelected.map((e) => e.model.id)).toContain("openai/gpt-burst-17");
    expect(burstSelected.map((e) => e.model.id)).not.toContain("openai/gpt-burst-1");
    expect(burstSelected.map((e) => e.model.id)).not.toContain("openai/gpt-burst-2");

    // Reserved open-weights slots ensure Google Gemma & OpenAI gpt-oss survive proprietary bursts
    const mixedGoogle = [
      ...Array.from({ length: 16 }, (_, i) => ({
        id: `google/gemini-new-${i + 1}`,
        name: `Google: Gemini New ${i + 1}`,
        created: 3000 + i,
        is_open_weight: false,
      })),
      {
        id: "google/gemma-4-26b-a4b-it",
        name: "Google: Gemma 4 26B A4B",
        created: 500,
        is_open_weight: true,
      },
      {
        id: "nvidia/nemotron-3.5-super-vl",
        name: "NVIDIA: Nemotron 3.5 Super VL",
        created: 2500,
        is_open_weight: true,
      },
      {
        id: "tencent/hy4.1-flash",
        name: "Tencent: Hy4.1 Flash",
        created: 2500,
        is_open_weight: true,
      },
      {
        id: "xiaomi/mimo-v2.6-pro",
        name: "Xiaomi: MiMo v2.6 Pro",
        created: 2500,
        is_open_weight: true,
      },
      {
        id: "thinkingmachines/inkling-2-mini",
        name: "Thinking Machines: Inkling 2 Mini",
        created: 2500,
        is_open_weight: true,
      },
      {
        id: "liquid/lfm-3-1.7b",
        name: "Liquid AI: LFM 3 1.7B",
        created: 2500,
        is_open_weight: true,
      },
    ];
    const mixedSelectedIds = selectTrackedOpenRouterModels(mixedGoogle).map((e) => e.model.id);
    expect(mixedSelectedIds).toContain("google/gemma-4-26b-a4b-it");
    expect(mixedSelectedIds).toContain("nvidia/nemotron-3.5-super-vl");
    expect(mixedSelectedIds).toContain("tencent/hy4.1-flash");
    expect(mixedSelectedIds).toContain("xiaomi/mimo-v2.6-pro");
    expect(mixedSelectedIds).toContain("thinkingmachines/inkling-2-mini");
    expect(mixedSelectedIds).toContain("liquid/lfm-3-1.7b");
    expect(mixedSelectedIds.filter((id) => id.startsWith("google/"))).toHaveLength(15);

    const modelsInput = [
      // 17 Meta models split across meta/ and meta-llama/
      ...Array.from({ length: 16 }, (_, i) => ({
        id: i % 2 === 0 ? `meta/muse-gen-${i + 1}` : `meta-llama/llama-gen-${i + 1}`,
        name: i % 2 === 0 ? `Meta: Muse Gen ${i + 1}` : `Meta: Llama Gen ${i + 1}`,
        created: 2000 - i * 100,
      })),
      { id: "meta/llama-legacy-1", name: "Meta: Llama Legacy 1", created: 100 },
      // Canonical collision test: older snapshot shares canonical_slug with newer model
      {
        id: "openai/gpt-4o",
        canonical_slug: "openai/gpt-4o",
        name: "OpenAI: GPT-4o",
        created: 250,
      },
      {
        id: "openai/gpt-4o-2024-08-06",
        canonical_slug: "openai/gpt-4o",
        name: "OpenAI: GPT-4o (2024-08-06)",
        created: 200,
      },
      // Older model matched via canonical_slug without collision
      {
        id: "anthropic/claude-3.5-sonnet-20241022",
        canonical_slug: "anthropic/claude-3.5-sonnet",
        name: "Anthropic: Claude 3.5 Sonnet",
        created: 150,
      },
    ];

    // Without existingIdentifiers: Meta gets only 15 newest (not 30+ across meta + meta-llama)
    const defaultSelected = selectTrackedOpenRouterModels(modelsInput);
    const defaultMetaIds = defaultSelected
      .filter((entry) => entry.companyMeta.slug === "meta")
      .map((entry) => entry.model.id);
    expect(defaultMetaIds).toHaveLength(15);
    expect(defaultMetaIds).toContain("meta/muse-gen-1");
    expect(defaultMetaIds).toContain("meta-llama/llama-gen-2");
    expect(defaultMetaIds).not.toContain("meta/llama-legacy-1");

    // With existingIdentifiers: matches older models outside top-15 and avoids canonical collision
    const matchedSelected = selectTrackedOpenRouterModels(modelsInput, {
      slugs: new Set(["llama-gen-16", "gpt-4o", "claude-3-5-sonnet"]),
      apiIds: new Set(["meta/llama-legacy-1"]),
    });
    const matchedIds = matchedSelected.map((entry) => entry.model.id);
    const matchedMetaIds = matchedSelected
      .filter((entry) => entry.companyMeta.slug === "meta")
      .map((entry) => entry.model.id);

    expect(matchedMetaIds).toHaveLength(17);
    expect(new Set(matchedMetaIds).size).toBe(17);
    expect(matchedIds).toContain("meta-llama/llama-gen-16");
    expect(matchedIds).toContain("meta/llama-legacy-1");
    expect(matchedIds).toContain("anthropic/claude-3.5-sonnet-20241022");
    expect(matchedIds).toContain("openai/gpt-4o");
    // Ensure gpt-4o appears once
    expect(matchedIds.filter((id) => id === "openai/gpt-4o")).toHaveLength(1);
  });

  it("suppresses identical AA scores within 0.001 tolerance and stages changed scores", () => {
    const preferred = new Map<string, number>([
      ["aa-intelligence-index", 67],
      ["aa-coding-index", 71],
      ["aa-output-speed", 112.4],
    ]);

    expect(
      areAaScoresUnchanged(
        {
          intelligenceIndex: 67.0005,
          codingIndex: 71,
          agenticIndex: null,
          outputTokensPerSec: 112.4004,
          ttftSeconds: null,
        },
        preferred,
      ),
    ).toBe(true);

    expect(
      areAaScoresUnchanged(
        {
          intelligenceIndex: 67.5,
          codingIndex: 71,
          agenticIndex: null,
          outputTokensPerSec: 112.4,
          ttftSeconds: null,
        },
        preferred,
      ),
    ).toBe(false);

    expect(
      areAaScoresUnchanged(
        {
          intelligenceIndex: 67,
          codingIndex: 71,
          agenticIndex: 55,
          outputTokensPerSec: 112.4,
          ttftSeconds: null,
        },
        preferred,
      ),
    ).toBe(false);
  });

  it("syncLiveModels writes verified price notes, deduplicates deprecation logs, and skips unchanged AA scores", async () => {
    const prevAaKey = process.env.AA_API_KEY;
    process.env.AA_API_KEY = "test-aa-key";

    const insertedPrices: Array<Record<string, unknown>> = [];
    const insertedChangelog: Array<Record<string, unknown>> = [];
    const insertedStaging: Array<Record<string, unknown>> = [];

    const existingChangelogRows = [
      {
        id: 1,
        modelId: 12,
        summary: "OpenRouter scheduled deprecation for Old Model on 2027-01-15",
      },
    ];

    const makeChain = (rows: unknown[]) => {
      const chain = {
        where: () => chain,
        innerJoin: () => chain,
        orderBy: () => chain,
        limit: async () => rows,
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
      };
      return chain;
    };

    const mockTx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === sources) return makeChain([{ id: 1 }]);
          if (table === models) {
            return makeChain([
              {
                id: 11,
                slug: "muse-spark-free",
                name: "Muse Spark Free",
                apiId: "meta/muse-spark-free",
                status: "active",
                contextTokens: 128000,
                maxOutputTokens: 8192,
              },
              {
                id: 12,
                slug: "old-model",
                name: "Old Model",
                apiId: "openai/old-model",
                status: "active",
                contextTokens: 128000,
                maxOutputTokens: 4096,
              },
            ]);
          }
          if (table === scores) {
            return makeChain([
              { modelId: 11, benchmarkSlug: "aa-intelligence-index", valueNum: "60.0000" },
              { modelId: 12, benchmarkSlug: "aa-intelligence-index", valueNum: "50.0000" },
            ]);
          }
          if (table === prices) return makeChain([]);
          if (table === changelog) return makeChain(existingChangelogRows);
          if (table === stagingChanges) return makeChain([]);
          return makeChain([]);
        },
      }),
      update: () => ({
        set: () => ({
          where: async () => {},
        }),
      }),
      insert: (table: unknown) => ({
        values: (vals: Record<string, unknown> | Array<Record<string, unknown>>) => {
          const rows = Array.isArray(vals) ? vals : [vals];
          if (table === prices) insertedPrices.push(...rows);
          if (table === changelog) insertedChangelog.push(...rows);
          if (table === stagingChanges) insertedStaging.push(...rows);
          const ret = { returning: async () => [{ id: 99 }] };
          return Object.assign(Promise.resolve(ret), ret);
        },
      }),
    };

    vi.spyOn(dbModule, "createWriteDbClient").mockReturnValue({
      db: {
        transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx),
      } as unknown as ReturnType<typeof dbModule.createWriteDbClient>["db"],
      client: { end: async () => {} },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("openrouter.ai")) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: "meta/muse-spark-free",
                  name: "Meta: Muse Spark Free",
                  created: 1700000200,
                  expiration_date: "2027-06-01",
                  pricing: { prompt: "0", completion: "0" },
                },
                {
                  id: "openai/old-model",
                  name: "OpenAI: Old Model",
                  created: 1700000100,
                  expiration_date: "2027-01-15",
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            intelligence_index_version: "v3.0",
            data: [
              {
                id: "aa-11",
                name: "Muse Spark Free",
                slug: "muse-spark-free",
                evaluations: { artificial_analysis_intelligence_index: 60 },
              },
              {
                id: "aa-12",
                name: "Old Model",
                slug: "old-model",
                evaluations: { artificial_analysis_intelligence_index: 54 },
              },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    const recordSpy = vi.spyOn(rollbackModule, "recordSyncRun").mockResolvedValue();
    try {
      const result = await syncLiveModels({ source: "all" });
      expect(recordSpy).toHaveBeenCalled();

      // $0/$0 free model auto-published with verified: openrouter-sync notes
      expect(result.autoUpdatedPrices).toBe(1);
      expect(insertedPrices).toHaveLength(1);
      expect(insertedPrices[0]?.notes).toBe("verified: openrouter-sync");
      expect(insertedPrices[0]?.inputPerMtok).toBe("0");
      expect(insertedPrices[0]?.outputPerMtok).toBe("0");

      // Deprecation changelog added for 2027-06-01, deduplicated for already-logged 2027-01-15
      const deprecationEntries = insertedChangelog.filter((c) => c.kind === "deprecation");
      expect(deprecationEntries).toHaveLength(1);
      expect(deprecationEntries[0]?.summary).toContain("2027-06-01");

      // AA score unchanged for model 11 (60 === 60), staged only for model 12 (50 -> 54)
      const stagedScores = insertedStaging.filter((s) => s.entity === "score");
      expect(stagedScores).toHaveLength(1);
      expect(stagedScores[0]?.entityId).toBe(12);
    } finally {
      if (prevAaKey === undefined) delete process.env.AA_API_KEY;
      else process.env.AA_API_KEY = prevAaKey;
    }
  });

  it("auto-publishes new OpenRouter models with audit_log, changelog release, safe pricing, and stages price anomalies & AA scores", async () => {
    const prevAaKey = process.env.AA_API_KEY;
    process.env.AA_API_KEY = "test-aa-key";

    const insertedCompanies: Array<Record<string, unknown>> = [];
    const insertedModels: Array<Record<string, unknown>> = [];
    const insertedPrices: Array<Record<string, unknown>> = [];
    const insertedChangelog: Array<Record<string, unknown>> = [];
    const insertedAuditLog: Array<Record<string, unknown>> = [];
    const insertedStaging: Array<Record<string, unknown>> = [];

    let nextModelId = 200;

    const makeChain = (rows: unknown[]) => {
      const chain = {
        where: () => chain,
        innerJoin: () => chain,
        orderBy: () => chain,
        limit: async () => rows,
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
      };
      return chain;
    };

    const mockTx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === sources) return makeChain([{ id: 1 }]);
          if (table === companies) return makeChain([]);
          if (table === models) return makeChain([]);
          if (table === scores) return makeChain([]);
          if (table === prices) return makeChain([]);
          if (table === stagingChanges) return makeChain([]);
          return makeChain([]);
        },
      }),
      update: () => ({
        set: () => ({
          where: async () => {},
        }),
      }),
      insert: (table: unknown) => ({
        values: (vals: Record<string, unknown> | Array<Record<string, unknown>>) => {
          const rows = Array.isArray(vals) ? vals : [vals];
          if (table === companies) insertedCompanies.push(...rows);
          if (table === models) insertedModels.push(...rows);
          if (table === prices) insertedPrices.push(...rows);
          if (table === changelog) insertedChangelog.push(...rows);
          if (table === auditLog) insertedAuditLog.push(...rows);
          if (table === stagingChanges) insertedStaging.push(...rows);

          const id = table === models ? nextModelId++ : 50;
          const ret = {
            returning: async () => [{ id }],
            onConflictDoNothing: () => ({ returning: async () => [{ id }] }),
          };
          return Object.assign(Promise.resolve(ret), ret);
        },
      }),
    };

    vi.spyOn(dbModule, "createWriteDbClient").mockReturnValue({
      db: {
        transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx),
      } as unknown as ReturnType<typeof dbModule.createWriteDbClient>["db"],
      client: { end: async () => {} },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("openrouter.ai")) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: "deepseek/deepseek-r2",
                  name: "DeepSeek: DeepSeek R2 (free)",
                  created: 1760000300,
                  context_length: 131072,
                  is_open_weight: true,
                  pricing: { prompt: "0.000001", completion: "0.000004" },
                  top_provider: { max_completion_tokens: 16384 },
                },
                {
                  // Duplicate normalized slug in same payload should not insert twice
                  id: "meta/llama-4-scout",
                  name: "Meta: Llama 4 Scout",
                  created: 1760000200,
                  pricing: { prompt: "0", completion: "0" },
                },
                {
                  id: "meta-llama/llama-4-scout",
                  name: "Meta: Llama 4 Scout",
                  created: 1760000150,
                  pricing: { prompt: "0", completion: "0" },
                },
                {
                  // Partial-zero pricing fails guardrail -> model auto-published, price staged
                  id: "openai/gpt-anomaly",
                  name: "OpenAI: GPT Anomaly",
                  created: 1760000100,
                  pricing: { prompt: "0", completion: "0.000005" },
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            intelligence_index_version: "v3.0",
            data: [
              {
                id: "aa-r2",
                name: "DeepSeek R2",
                slug: "deepseek-r2",
                evaluations: { artificial_analysis_intelligence_index: 74 },
              },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    const recordSpy = vi.spyOn(rollbackModule, "recordSyncRun").mockResolvedValue();
    try {
      expect(inferModelFamily("DeepSeek R2 (free)")).toBe("DeepSeek R2");
      expect(inferModelFamily("o3-mini")).toBe("o-series");

      const result = await syncLiveModels({ source: "all" });
      expect(recordSpy).toHaveBeenCalled();

      expect(result.stagedModels).toBe(0);
      expect(result.autoPublishedModels).toBe(3);
      expect(result.stagedPrices).toBe(1);
      expect(result.stagedScores).toBe(1);

      // Missing companies inserted once per company slug (in TRACKED_COMPANIES order)
      expect(insertedCompanies.map((c) => c.slug)).toEqual(["openai", "deepseek", "meta"]);

      // Duplicate normalized slug across meta/ and meta-llama/ only inserts 1 model row
      expect(insertedModels).toHaveLength(3);
      const deepseekModel = insertedModels.find((m) => m.slug === "deepseek-r2");
      expect(deepseekModel).toMatchObject({
        slug: "deepseek-r2",
        name: "DeepSeek R2 (free)",
        family: "DeepSeek R2",
        apiId: "deepseek/deepseek-r2",
        tier: "General",
        status: "active",
        openWeights: true,
        license: "Open weights",
        bestFor: null,
        description: null,
      });

      // Safe prices inserted with verified: openrouter-sync (id 200=gpt-anomaly, 201=deepseek-r2, 202=llama-4-scout)
      expect(insertedPrices).toHaveLength(2);
      const deepseekPrice = insertedPrices.find((p) => p.modelId === 201);
      expect(deepseekPrice).toMatchObject({
        modelId: 201,
        inputPerMtok: "1",
        outputPerMtok: "4",
        notes: "verified: openrouter-sync",
        isPreferred: true,
      });
      const llamaPrice = insertedPrices.find((p) => p.modelId === 202);
      expect(llamaPrice).toMatchObject({
        modelId: 202,
        inputPerMtok: "0",
        outputPerMtok: "0",
        notes: "verified: openrouter-sync",
      });

      // Release changelog + auto_publish_model audit_log for all 3 auto-published models
      const releases = insertedChangelog.filter((c) => c.kind === "release");
      expect(releases).toHaveLength(3);
      expect(
        releases.some((r) =>
          /^(?:New model|Added to directory): DeepSeek R2 \(free\)/.test(String(r.summary ?? "")),
        ),
      ).toBe(true);

      const autoPublishAudits = insertedAuditLog.filter((a) => a.action === "auto_publish_model");
      expect(autoPublishAudits).toHaveLength(3);
      const deepseekAudit = autoPublishAudits.find(
        (a) => (a.details as Record<string, unknown>).slug === "deepseek-r2",
      );
      expect(deepseekAudit).toMatchObject({
        actorGithubId: "auto-sync",
        action: "auto_publish_model",
        targetType: "model",
        targetId: "201",
        details: {
          slug: "deepseek-r2",
          apiId: "deepseek/deepseek-r2",
          source: "OpenRouter",
        },
      });

      // Unsafe price anomaly staged in stagingChanges (entity: price)
      const stagedPriceRows = insertedStaging.filter((s) => s.entity === "price");
      expect(stagedPriceRows).toHaveLength(1);
      expect(stagedPriceRows[0]?.entityId).toBe(200);
      expect((stagedPriceRows[0]?.payload as Record<string, unknown>).slug).toBe("gpt-anomaly");

      // AA score staged for newly auto-published model
      const stagedScoreRows = insertedStaging.filter((s) => s.entity === "score");
      expect(stagedScoreRows).toHaveLength(1);
      expect(stagedScoreRows[0]?.entityId).toBe(201);
    } finally {
      if (prevAaKey === undefined) delete process.env.AA_API_KEY;
      else process.env.AA_API_KEY = prevAaKey;
    }
  });

  it("approveStagedChange writes verified: admin-approved notes and retires prior preferred AA scores", async () => {
    const prevWriteUrl = process.env.DATABASE_WRITE_URL;
    process.env.DATABASE_WRITE_URL = "postgresql://user:pass@localhost:5432/test";
    stagingReviewMocks.txUpdateCalls = [];
    stagingReviewMocks.txInsertCalls = [];
    stagingReviewMocks.stagedRow = {
      id: 42,
      entity: "price",
      entityId: 15,
      state: "pending",
      payload: {
        slug: "claude-sonnet-4",
        name: "Claude Sonnet 4",
        inputPerMtok: "3",
        outputPerMtok: "15",
        aaScores: {
          intelligenceIndex: 68,
          codingIndex: null,
          agenticIndex: null,
          outputTokensPerSec: null,
          ttftSeconds: null,
          measuredAt: "2026-12-20T00:00:00.000Z",
        },
        sourceUrl: "https://openrouter.ai/api/v1/models",
        sourcePublisher: "OpenRouter",
      },
    };

    try {
      await approveStagedChange({ id: 42, actorGithubId: "admin-1" });

      const insertedPrice = stagingReviewMocks.txInsertCalls.find((c) => c.table === prices);
      expect(insertedPrice?.values.notes).toBe("verified: admin-approved");

      const scoreRetirementIndex = stagingReviewMocks.txUpdateCalls.findIndex(
        (c) => c.table === scores && c.values.isPreferred === false,
      );
      const insertedScore = stagingReviewMocks.txInsertCalls.find((c) => c.table === scores);
      expect(scoreRetirementIndex).toBeGreaterThanOrEqual(0);
      expect(insertedScore?.values.isPreferred).toBe(true);
    } finally {
      if (prevWriteUrl === undefined) delete process.env.DATABASE_WRITE_URL;
      else process.env.DATABASE_WRITE_URL = prevWriteUrl;
    }
  });

  it("captures cleaned OpenRouter descriptions on new models and backfills only empty descriptions on existing models", async () => {
    const insertedModels: Array<Record<string, unknown>> = [];
    const updatedModels: Array<{ values: Record<string, unknown> }> = [];
    const longDescription = "x".repeat(2100);

    const makeChain = (rows: unknown[]) => {
      const chain = {
        where: () => chain,
        innerJoin: () => chain,
        orderBy: () => chain,
        limit: async () => rows,
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
      };
      return chain;
    };

    const mockTx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === sources) return makeChain([{ id: 1 }]);
          if (table === companies) return makeChain([{ id: 1, slug: "deepseek" }]);
          if (table === models) {
            return makeChain([
              {
                id: 31,
                slug: "nano-banana-3",
                name: "Nano Banana 3",
                apiId: "google/nano-banana-3",
                status: "active",
                contextTokens: 131072,
                maxOutputTokens: 8192,
                description: null,
              },
              {
                id: 32,
                slug: "empty-desc-model",
                name: "Empty Desc Model",
                apiId: "openai/empty-desc-model",
                status: "active",
                contextTokens: 128000,
                maxOutputTokens: 16384,
                description: "",
              },
              {
                id: 33,
                slug: "curated-model",
                name: "Curated Model",
                apiId: "anthropic/curated-model",
                status: "active",
                contextTokens: 200000,
                maxOutputTokens: 8192,
                description: "Curated hand-written description",
              },
            ]);
          }
          if (table === scores) return makeChain([]);
          if (table === prices) {
            return makeChain([
              { modelId: 31, inputPerMtok: "1", outputPerMtok: "2" },
              { modelId: 32, inputPerMtok: "1", outputPerMtok: "2" },
              { modelId: 33, inputPerMtok: "1", outputPerMtok: "2" },
            ]);
          }
          if (table === stagingChanges) return makeChain([]);
          return makeChain([]);
        },
      }),
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: async () => {
            if (table === models) {
              updatedModels.push({ values });
            }
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: (vals: Record<string, unknown> | Array<Record<string, unknown>>) => {
          const rows = Array.isArray(vals) ? vals : [vals];
          if (table === models) insertedModels.push(...rows);
          const ret = { returning: async () => [{ id: 300 }] };
          return Object.assign(Promise.resolve(ret), ret);
        },
      }),
    };

    vi.spyOn(dbModule, "createWriteDbClient").mockReturnValue({
      db: {
        transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx),
      } as unknown as ReturnType<typeof dbModule.createWriteDbClient>["db"],
      client: { end: async () => {} },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: [
                {
                  id: "google/nano-banana-3",
                  name: "Google: Nano Banana 3",
                  created: 1760000400,
                  description: "  Multimodal image generation\u0007 and editing model.  ",
                  pricing: { prompt: "0.000001", completion: "0.000002" },
                },
                {
                  id: "openai/empty-desc-model",
                  name: "OpenAI: Empty Desc Model",
                  created: 1760000300,
                  description: longDescription,
                  pricing: { prompt: "0.000001", completion: "0.000002" },
                },
                {
                  id: "anthropic/curated-model",
                  name: "Anthropic: Curated Model",
                  created: 1760000200,
                  description: "OpenRouter upstream description should not overwrite curated",
                  pricing: { prompt: "0.000001", completion: "0.000002" },
                },
                {
                  id: "deepseek/new-model-with-desc",
                  name: "DeepSeek: New Model With Desc",
                  created: 1760000500,
                  description: " \n\tFast reasoning model from OpenRouter.\u0000 ",
                  pricing: { prompt: "0.000001", completion: "0.000002" },
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    );

    const recordSpy = vi.spyOn(rollbackModule, "recordSyncRun").mockResolvedValue();
    const result = await syncLiveModels({ source: "openrouter" });
    expect(recordSpy).toHaveBeenCalled();

    expect(result.autoPublishedModels).toBe(1);
    expect(result.autoFilledSpecs).toBe(2);

    // New model receives cleaned OpenRouter description
    expect(insertedModels).toHaveLength(1);
    expect(insertedModels[0]?.slug).toBe("new-model-with-desc");
    expect(insertedModels[0]?.description).toBe("Fast reasoning model from OpenRouter.");

    // Existing null and "" descriptions backfilled (and truncated to 2000 chars); curated untouched
    expect(updatedModels).toHaveLength(2);
    const updatedDescriptions = updatedModels.map((u) => u.values.description);
    expect(updatedDescriptions).toContain("Multimodal image generation and editing model.");
    expect(updatedDescriptions).toContain("x".repeat(2000));
  });

  it("preloads catalog state without N+1 selects, closes active prices before bulk insert, and deduplicates pendingKeys", async () => {
    const prevAaKey = process.env.AA_API_KEY;
    process.env.AA_API_KEY = "test-aa-key";

    let selectCalls = 0;
    const writeSequence: string[] = [];
    const insertedPrices: Array<Record<string, unknown>> = [];
    const insertedChangelog: Array<Record<string, unknown>> = [];
    const insertedAuditLog: Array<Record<string, unknown>> = [];
    const insertedStaging: Array<Record<string, unknown>> = [];

    const makeChain = (rows: unknown[]) => {
      const chain = {
        where: () => chain,
        innerJoin: () => chain,
        orderBy: () => chain,
        limit: async () => rows,
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
      };
      return chain;
    };

    const existingModelsList = Array.from({ length: 10 }, (_, idx) => ({
      id: idx + 1,
      slug: `model-${idx + 1}`,
      name: `Model ${idx + 1}`,
      apiId: `openai/model-${idx + 1}`,
      status: "active",
      contextTokens: 128000,
      maxOutputTokens: 8192,
      description: "Existing description",
    }));

    const existingActivePricesList = existingModelsList.map((m) => ({
      modelId: m.id,
      inputPerMtok: "2",
      outputPerMtok: "10",
    }));

    const mockTx = {
      select: () => {
        selectCalls += 1;
        return {
          from: (table: unknown) => {
            if (table === sources) return makeChain([{ id: 1 }]);
            if (table === companies) return makeChain([{ id: 1, slug: "openai" }]);
            if (table === models) return makeChain(existingModelsList);
            if (table === scores) return makeChain([]);
            if (table === prices) return makeChain(existingActivePricesList);
            if (table === stagingChanges) {
              return makeChain([
                { entity: "price", payload: { slug: "model-2" } },
                { entity: "score", payload: { slug: "model-3" } },
              ]);
            }
            if (table === changelog) return makeChain([]);
            return makeChain([]);
          },
        };
      },
      update: (table: unknown) => ({
        set: () => ({
          where: async () => {
            if (table === prices) writeSequence.push("update:prices");
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: (vals: Record<string, unknown> | Array<Record<string, unknown>>) => {
          const rows = Array.isArray(vals) ? vals : [vals];
          if (table === prices) {
            writeSequence.push("insert:prices");
            insertedPrices.push(...rows);
          }
          if (table === changelog) {
            writeSequence.push("insert:changelog");
            insertedChangelog.push(...rows);
          }
          if (table === auditLog) {
            writeSequence.push("insert:auditLog");
            insertedAuditLog.push(...rows);
          }
          if (table === stagingChanges) {
            writeSequence.push("insert:stagingChanges");
            insertedStaging.push(...rows);
          }
          const ret = { returning: async () => [{ id: 999 }] };
          return Object.assign(Promise.resolve(ret), ret);
        },
      }),
    };

    vi.spyOn(dbModule, "createWriteDbClient").mockReturnValue({
      db: {
        transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx),
      } as unknown as ReturnType<typeof dbModule.createWriteDbClient>["db"],
      client: { end: async () => {} },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("openrouter.ai")) {
          return new Response(
            JSON.stringify({
              data: existingModelsList.map((m, idx) => ({
                id: m.apiId,
                name: `OpenAI: ${m.name}`,
                created: 1760000000 + idx,
                // model-1: safe price update (2 -> 3); model-2 & model-3: unsafe >3x jump (2 -> 20); rest unchanged
                pricing:
                  idx === 0
                    ? { prompt: "0.000003", completion: "0.000010" }
                    : idx === 1 || idx === 2
                      ? { prompt: "0.000020", completion: "0.000010" }
                      : { prompt: "0.000002", completion: "0.000010" },
              })),
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            intelligence_index_version: "v3.0",
            data: [
              // model-3 has a preloaded pending score; model-4 does not
              {
                id: "aa-3",
                name: "Model 3",
                slug: "model-3",
                evaluations: { artificial_analysis_intelligence_index: 70 },
              },
              {
                id: "aa-4",
                name: "Model 4",
                slug: "model-4",
                evaluations: { artificial_analysis_intelligence_index: 75 },
              },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    const recordSpy = vi.spyOn(rollbackModule, "recordSyncRun").mockResolvedValue();
    try {
      const result = await syncLiveModels({ source: "all" });
      expect(recordSpy).toHaveBeenCalled();

      expect(result.autoUpdatedPrices).toBe(1);
      // model-2 already had pending price:model-2, so only model-3 price jump is staged
      expect(result.stagedPrices).toBe(1);
      // model-3 already had pending score:model-3, so only model-4 score is staged
      expect(result.stagedScores).toBe(1);

      // Constant number of SELECTs regardless of 10+ models (sources x2, models, scores, companies, prices, stagingChanges, changelog = 8)
      expect(selectCalls).toBe(8);

      // Closing existing active prices MUST run before inserting new prices, with one batch call each,
      // followed by a batch lastCheckedAt refresh for unchanged active prices.
      expect(writeSequence).toEqual([
        "update:prices",
        "insert:prices",
        "update:prices",
        "insert:changelog",
        "insert:auditLog",
        "insert:stagingChanges",
      ]);
      expect(insertedPrices).toHaveLength(1);
      expect(insertedPrices[0]?.modelId).toBe(1);
      expect(insertedChangelog).toHaveLength(1);
      expect(insertedAuditLog).toHaveLength(1);
      expect(insertedStaging).toHaveLength(2);
    } finally {
      if (prevAaKey === undefined) delete process.env.AA_API_KEY;
      else process.env.AA_API_KEY = prevAaKey;
    }
  });
});
