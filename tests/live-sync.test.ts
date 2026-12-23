import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as cronSyncGet } from "@/app/api/cron/sync/route";
import { POST as revalidatePost } from "@/app/api/revalidate/route";
import * as dbModule from "@/lib/db";
import { benchmarks, changelog, models, prices, scores, sources, stagingChanges } from "@/lib/db/schema";
import {
  areAaScoresUnchanged,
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
        });
        const tx = {
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                if (table === stagingChanges) {
                  return makeLimit(stagingReviewMocks.stagedRow ? [stagingReviewMocks.stagedRow] : []);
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
              where: async () => {
                stagingReviewMocks.txUpdateCalls.push({ table, values });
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

  it("requires valid REVALIDATE_SECRET on POST /api/revalidate", async () => {
    const prev = process.env.REVALIDATE_SECRET;
    process.env.REVALIDATE_SECRET = "test-revalidate-secret";
    try {
      const badReq = new Request("http://localhost:3000/api/revalidate", {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
      });
      const badRes = await revalidatePost(badReq);
      expect(badRes.status).toBe(401);

      const okReq = new Request("http://localhost:3000/api/revalidate", {
        method: "POST",
        headers: { authorization: "Bearer test-revalidate-secret" },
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
    expect(isSafeAutoPriceChange(null, { inputPerMtok: Number.NaN, outputPerMtok: 5 })).toBe(
      false,
    );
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

  it("supports meta prefix, deduplicates by company slug, and includes existing models outside top-5", () => {
    const modelsInput = [
      // 7 Meta models split across meta/ and meta-llama/
      { id: "meta/muse-wonder", name: "Meta: Muse Wonder", created: 700 },
      { id: "meta-llama/llama-4-maverick", name: "Meta: Llama 4 Maverick", created: 600 },
      { id: "meta/muse-ember", name: "Meta: Muse Ember", created: 500 },
      { id: "meta-llama/llama-4-scout", name: "Meta: Llama 4 Scout", created: 400 },
      { id: "meta/muse-spark-open", name: "Meta: Muse Spark Open", created: 300 },
      { id: "meta-llama/llama-3.3-70b-instruct", name: "Meta: Llama 3.3 70B", created: 200 },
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

    // Without existingIdentifiers: Meta gets only 5 newest (not 10 across meta + meta-llama)
    const defaultSelected = selectTrackedOpenRouterModels(modelsInput);
    const defaultMetaIds = defaultSelected
      .filter((entry) => entry.companyMeta.slug === "meta")
      .map((entry) => entry.model.id);
    expect(defaultMetaIds).toHaveLength(5);
    expect(defaultMetaIds).toContain("meta/muse-wonder");
    expect(defaultMetaIds).toContain("meta-llama/llama-4-maverick");
    expect(defaultMetaIds).not.toContain("meta/llama-legacy-1");

    // With existingIdentifiers: matches older models outside top-5 and avoids canonical collision
    const matchedSelected = selectTrackedOpenRouterModels(modelsInput, {
      slugs: new Set(["llama-3-3-70b-instruct", "gpt-4o", "claude-3-5-sonnet"]),
      apiIds: new Set(["meta/llama-legacy-1"]),
    });
    const matchedIds = matchedSelected.map((entry) => entry.model.id);
    const matchedMetaIds = matchedSelected
      .filter((entry) => entry.companyMeta.slug === "meta")
      .map((entry) => entry.model.id);

    expect(matchedMetaIds).toHaveLength(7);
    expect(new Set(matchedMetaIds).size).toBe(7);
    expect(matchedIds).toContain("meta-llama/llama-3.3-70b-instruct");
    expect(matchedIds).toContain("meta/llama-legacy-1");
    expect(matchedIds).toContain("anthropic/claude-3.5-sonnet-20241022");
    expect(matchedIds).toContain("openai/gpt-4o");
    // Ensure gpt-4o appears once (top-5 slice includes both openai entries unless >5 openai exist; verify no duplicate ids)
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
      { id: 1, summary: "OpenRouter scheduled deprecation for Old Model on 2027-01-15" },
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
        values: (vals: Record<string, unknown>) => {
          if (table === prices) insertedPrices.push(vals);
          if (table === changelog) insertedChangelog.push(vals);
          if (table === stagingChanges) insertedStaging.push(vals);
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

    try {
      const result = await syncLiveModels({ source: "all" });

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
});
