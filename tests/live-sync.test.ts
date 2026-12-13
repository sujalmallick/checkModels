import { describe, expect, it } from "vitest";
import { GET as cronSyncGet } from "@/app/api/cron/sync/route";
import { POST as revalidatePost } from "@/app/api/revalidate/route";
import {
  isSafeAutoPriceChange,
  parseArtificialAnalysisPayload,
  parseOpenRouterPayload,
} from "@/lib/sync/live-sync";

describe("live-sync payload validation", () => {
  it("parses valid OpenRouter models with extra fields and skips malformed rows", () => {
    const payload = {
      data: [
        {
          id: "anthropic/claude-sonnet-4",
          name: "Anthropic: Claude Sonnet 4",
          context_length: 200000,
          pricing: { prompt: "0.000003", completion: "0.000015" },
          future_field_ignored: { nested: true },
        },
        {
          // malformed: missing name
          id: "openai/bad-row",
        },
      ],
    };
    const parsed = parseOpenRouterPayload(payload);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.id).toBe("anthropic/claude-sonnet-4");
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

    // Zero, negative, or non-finite values: never auto-publish
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 1, outputPerMtok: 5 },
        { inputPerMtok: 0, outputPerMtok: 5 },
      ),
    ).toBe(false);
    expect(isSafeAutoPriceChange(null, { inputPerMtok: -1, outputPerMtok: 5 })).toBe(false);
    expect(isSafeAutoPriceChange(null, { inputPerMtok: null, outputPerMtok: null })).toBe(false);
  });
});
