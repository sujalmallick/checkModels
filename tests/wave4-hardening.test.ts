import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getAdminOps } from "@/app/api/admin/ops/route";
import { GET as getPublicModels } from "@/app/api/v1/models/route";
import { GET as getModelHistory } from "@/app/api/v1/models/[slug]/history/route";
import * as adminAuth from "@/lib/auth/admin";
import * as dbModule from "@/lib/db";
import { MODELS } from "@/lib/data/models";
import { resolvePriceCheckedAt } from "@/lib/data/repository";
import { expandBenchmarkScores } from "@/lib/benchmarks/format";
import { buildRssXml, parsePriceChangePctFromSummary } from "@/lib/changelog";
import { estimateWorkloadCost, formatUsd, MAX_REQUESTS_PER_DAY } from "@/lib/calculator";
import { alignBenchmarks } from "@/lib/compare-matrix";
import { parseQuery } from "@/lib/query";
import { resolveBestFor } from "@/lib/model-display";
import { buildModelsCsv } from "@/lib/list-export";
import { contrastRatio } from "@/lib/brand";
import { isBlockedIp, validateIngestionUrl } from "@/lib/security/sanitize";
import { scrubObject } from "@/lib/logging";
import { normalizeLiveBenchModelKey } from "@/lib/sync/livebench-sync";
import { etagMatches, hasDuplicateQueryParams } from "@/lib/api/public-json-response";
import { HistoryQuerySchema } from "@/lib/api/model-history";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Wave 4: freshness, caching, API hardening & edge cases", () => {
  it("resolvePriceCheckedAt prefers lastCheckedAt over effectiveFrom", () => {
    const res = resolvePriceCheckedAt(
      {
        effectiveFrom: new Date("2026-12-01T00:00:00Z"),
        lastCheckedAt: new Date("2026-12-26T00:00:00Z"),
        notes: "verified: openrouter-sync",
        sourceUrl: "https://openrouter.ai/api/v1/models",
        sourcePublisher: "OpenRouter",
      },
      undefined,
    );
    expect(res).toBe("2026-12-26");
  });

  it("rejects duplicate query params, leading-zero limits, allows max_output_price=0, and matches weak/list ETags", async () => {
    expect(hasDuplicateQueryParams(new URLSearchParams("limit=1&limit=200"))).toBe(true);
    expect(hasDuplicateQueryParams(new URLSearchParams("limit=10&type=prices"))).toBe(false);
    expect(HistoryQuerySchema.safeParse({ limit: "0050" }).success).toBe(false);
    expect(HistoryQuerySchema.safeParse({ limit: "50" }).success).toBe(true);

    expect(etagMatches('W/"abc123"', '"abc123"')).toBe(true);
    expect(etagMatches('"other", W/"abc123"', '"abc123"')).toBe(true);
    expect(etagMatches('"nope"', '"abc123"')).toBe(false);

    const dupModels = await getPublicModels(
      new Request("http://localhost:3000/api/v1/models?company=openai&company=meta", {
        headers: { "x-forwarded-for": "198.51.100.11" },
      }),
    );
    expect(dupModels.status).toBe(400);
    expect(dupModels.headers.get("Cache-Control")).toBe("no-store");

    const freeModels = await getPublicModels(
      new Request("http://localhost:3000/api/v1/models?max_output_price=0", {
        headers: { "x-forwarded-for": "198.51.100.12" },
      }),
    );
    expect(freeModels.status).toBe(200);

    const dupHistory = await getModelHistory(
      new Request("http://localhost:3000/api/v1/models/claude-sonnet-4/history?limit=1&limit=50", {
        headers: { "x-forwarded-for": "198.51.100.13" },
      }),
      { params: Promise.resolve({ slug: "claude-sonnet-4" }) },
    );
    expect(dupHistory.status).toBe(400);
    expect(dupHistory.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 401 and 503 with no-store from /api/admin/ops", async () => {
    vi.spyOn(adminAuth, "getAdminSession").mockResolvedValueOnce(null);
    const res401 = await getAdminOps();
    expect(res401.status).toBe(401);
    expect(res401.headers.get("Cache-Control")).toBe("no-store");

    vi.spyOn(adminAuth, "getAdminSession").mockResolvedValueOnce({
      githubId: "12345678",
      login: "owner",
      exp: Date.now() + 60_000,
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(dbModule, "createDbClient").mockImplementationOnce(() => {
      throw new Error("Connection refused");
    });
    const res503 = await getAdminOps();
    expect(res503.status).toBe(503);
    expect(res503.headers.get("Cache-Control")).toBe("no-store");
  });

  it("blocks bracketed IPv6, URL credentials/ports, and scrubs DSNs + GitHub tokens + circular refs", () => {
    expect(isBlockedIp("[::1]")).toBe(true);
    expect(isBlockedIp("[fe80::1]")).toBe(true);
    expect(() => validateIngestionUrl("https://user:pass@openrouter.ai/api/v1/models")).toThrow();
    expect(() => validateIngestionUrl("https://openrouter.ai:8443/api/v1/models")).toThrow();

    const fakeToken = `${"gh"}${"p_"}${"x".repeat(20)}`;
    const circular: Record<string, unknown> = {
      msg: `db=postgresql://admin:s3cr3t@host/db token=${fakeToken}`,
    };
    circular.self = circular;
    const scrubbed = scrubObject(circular) as Record<string, unknown>;
    expect(String(scrubbed.msg)).not.toContain("s3cr3t");
    expect(String(scrubbed.msg)).not.toContain(fakeToken);
    expect(scrubbed.self).toBe("[Circular]");
  });

  it("keeps -max in LiveBench normalized keys (prevents qwen3-max vs qwen3 collision)", () => {
    expect(normalizeLiveBenchModelKey("qwen3-max")).toBe("qwen3-max");
    expect(normalizeLiveBenchModelKey("qwen3")).toBe("qwen3");
    expect(normalizeLiveBenchModelKey("gpt-5-5-xhigh")).toBe("gpt-5-5");
  });

  it("handles LiveBench barPct, comma changelog prices, strict RSS dates, calculator Infinity, and latest alignBenchmarks", () => {
    const expanded = expandBenchmarkScores([
      {
        benchmarkSlug: "livebench-coding",
        benchmarkName: "LiveBench · Coding",
        publisher: "LiveBench",
        kind: "independent",
        valueText: "78.5",
        valueNum: 78.5,
        unit: "score (0-100)",
        measuredAt: "2026-12-01",
        sourceUrl: "https://livebench.ai/",
        glossaryNote: "",
      },
    ]);
    expect(expanded[0]?.barPct).toBe(78.5);

    expect(parsePriceChangePctFromSummary("$1,000 / $2,000 → $500 / $1,000")).toBe(-50);

    const rss = buildRssXml([
      {
        id: "bad-date",
        modelSlug: "m",
        modelName: "M",
        companyName: "C",
        kind: "release",
        summary: "Invalid calendar date",
        happenedAt: "2026-02-31",
      },
    ]);
    expect(rss).not.toContain("<pubDate>");

    const est = estimateWorkloadCost(
      { inputPerMtok: 1, outputPerMtok: 1, cachedInputPerMtok: 0.5 },
      {
        inputTokensPerReq: 1000,
        outputTokensPerReq: 1000,
        requestsPerDay: Number.POSITIVE_INFINITY,
        cacheHitRatio: Number.POSITIVE_INFINITY,
      },
    );
    expect(est.dailyUsd).toBeCloseTo(MAX_REQUESTS_PER_DAY * 0.0015, 2);
    expect(formatUsd(0.0999)).toBe("$0.10");
    expect(formatUsd(0.00999)).toBe("$0.010");

    const base = MODELS[0]!;
    const aligned = alignBenchmarks([
      {
        ...base,
        scores: [
          {
            benchmarkSlug: "bench-one",
            benchmarkName: "Bench One",
            publisher: "Lab",
            kind: "lab",
            valueText: "50%",
            valueNum: 50,
            unit: "%",
            measuredAt: "2026-01-01",
            sourceUrl: "https://example.com",
            glossaryNote: "",
          },
          {
            benchmarkSlug: "bench-one",
            benchmarkName: "Bench One",
            publisher: "Lab",
            kind: "lab",
            valueText: "90%",
            valueNum: 90,
            unit: "%",
            measuredAt: "2026-12-01",
            sourceUrl: "https://example.com",
            glossaryNote: "",
          },
        ],
      },
    ]);
    expect(aligned[0]?.values[0]?.numericValue).toBe(90);
  });

  it("fixes parseQuery per 1M / 1m tokens, audio-only resolveBestFor, CRLF CSV, and invalid hex contrast", () => {
    const p1 = parseQuery("under $5/1m");
    expect(p1.maxOutputPrice).toBe(5);
    expect(p1.textTerms).toBe("");

    const p2 = parseQuery("1m tokens");
    expect(p2.minContextTokens).toBe(1_000_000);

    const p3 = parseQuery("<= -2");
    expect(p3.maxOutputPrice).toBeNull();

    expect(
      resolveBestFor({
        bestFor: "",
        name: "Whisper-like",
        modalitiesIn: ["audio"],
        modalitiesOut: ["text"],
        contextTokens: Number.POSITIVE_INFINITY,
        outputPerMtok: 1,
        openWeights: false,
      }),
    ).toBe("Low-cost, high-volume audio & text");

    expect(buildModelsCsv([MODELS[0]!])).toContain("\r\n");
    expect(contrastRatio("#zzz", "#f4f1ea")).toBe(contrastRatio("#000000", "#f4f1ea"));
  });
});
