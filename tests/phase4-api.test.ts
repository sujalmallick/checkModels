import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getV1Models } from "@/app/api/v1/models/route";
import { GET as getStaticModelsJson } from "@/app/data/models.json/route";
import { PUBLIC_CACHE_CONTROL } from "@/lib/api/models-payload";
import { LAST_UPDATED_LABEL } from "@/lib/data/models";
import { resetMemoryRateLimiterForTests } from "@/lib/rate-limit";

describe("Phase 4 public JSON API & caching", () => {
  beforeEach(() => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "1");
    resetMemoryRateLimiterForTests();
  });

  it("returns 200 with Cache-Control, ETag, and 304 on matching If-None-Match", async () => {
    const req1 = new Request("http://localhost:3000/api/v1/models", {
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    const res1 = await getV1Models(req1);
    expect(res1.status).toBe(200);
    expect(res1.headers.get("cache-control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(PUBLIC_CACHE_CONTROL).toBe("public, s-maxage=600, stale-while-revalidate=3600");
    expect(res1.headers.get("x-ratelimit-limit")).toBeNull();
    expect(res1.headers.get("x-ratelimit-remaining")).toBeNull();
    expect(res1.headers.get("x-ratelimit-reset")).toBeNull();

    const etag = res1.headers.get("etag");
    expect(etag).toBeTruthy();

    const json = (await res1.json()) as {
      version: string;
      updatedLabel: string;
      count: number;
      models: Array<{ slug: string; pricing: { inputPerMtok: number | null } }>;
    };
    expect(json.version).toBe("v1");
    expect(json.updatedLabel).toBe(LAST_UPDATED_LABEL);
    expect(json.count).toBe(16);

    const req2 = new Request("http://localhost:3000/api/v1/models", {
      headers: {
        "x-forwarded-for": "203.0.113.10",
        "if-none-match": etag ?? "",
      },
    });
    const res2 = await getV1Models(req2);
    expect(res2.status).toBe(304);
  });

  it("supports /data/models.json and query filters while preserving null", async () => {
    const resAll = await getStaticModelsJson(
      new Request("http://localhost:3000/data/models.json", {
        headers: { "x-forwarded-for": "203.0.113.11" },
      }),
    );
    expect(resAll.status).toBe(200);
    expect(resAll.headers.get("etag")).toBeTruthy();

    const resFiltered = await getV1Models(
      new Request("http://localhost:3000/api/v1/models?company=meta&open_weights=true", {
        headers: { "x-forwarded-for": "203.0.113.12" },
      }),
    );
    expect(resFiltered.status).toBe(200);
    const body = (await resFiltered.json()) as {
      count: number;
      models: Array<{ slug: string; pricing: { inputPerMtok: number | null } }>;
    };
    expect(body.count).toBe(1);
    expect(body.models[0]?.slug).toBe("llama-4-maverick");
    expect(body.models[0]?.pricing.inputPerMtok).toBeNull();
  });

  it("supports q, max_output_price, min_context, and sort without exposing AA metrics", async () => {
    const res = await getV1Models(
      new Request("http://localhost:3000/api/v1/models?min_context=1000000&sort=cheapest", {
        headers: { "x-forwarded-for": "203.0.113.15" },
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      count: number;
      models: Array<{
        contextTokens: number | null;
        pricing: { blendedPerMtok: number | null };
        scores: Array<{ benchmarkSlug: string }>;
      }>;
    };
    expect(json.count).toBeGreaterThan(0);
    for (const m of json.models) {
      expect(m.contextTokens).toBeGreaterThanOrEqual(1_000_000);
      for (const s of m.scores) {
        expect(s.benchmarkSlug.startsWith("aa-")).toBe(false);
      }
    }

    const qRes = await getV1Models(
      new Request("http://localhost:3000/api/v1/models?q=claude", {
        headers: { "x-forwarded-for": "203.0.113.16" },
      }),
    );
    expect(qRes.status).toBe(200);
    const qJson = (await qRes.json()) as { count: number };
    expect(qJson.count).toBeGreaterThan(0);

    // Invalid params and AA-backed sort="fastest" must be rejected with 400
    const badPrice = await getV1Models(
      new Request("http://localhost:3000/api/v1/models?max_output_price=-5", {
        headers: { "x-forwarded-for": "203.0.113.17" },
      }),
    );
    expect(badPrice.status).toBe(400);

    const badSort = await getV1Models(
      new Request("http://localhost:3000/api/v1/models?sort=fastest", {
        headers: { "x-forwarded-for": "203.0.113.18" },
      }),
    );
    expect(badSort.status).toBe(400);
  });

  it("allows 60 requests per minute per IP and returns 429 on the 61st request", async () => {
    const ip = "198.51.100.77";
    for (let i = 0; i < 60; i++) {
      const res = await getV1Models(
        new Request("http://localhost:3000/api/v1/models", {
          headers: { "x-forwarded-for": ip },
        }),
      );
      expect(res.status).toBe(200);
    }

    const res61 = await getV1Models(
      new Request("http://localhost:3000/api/v1/models", {
        headers: { "x-forwarded-for": ip },
      }),
    );
    expect(res61.status).toBe(429);
    expect(res61.headers.get("retry-after")).toBeTruthy();
  });

  it("expires public model cache tags immediately via { expire: 0 }", async () => {
    vi.resetModules();
    const revalidateTagMock = vi.fn();
    vi.doMock("next/cache", () => ({
      revalidateTag: revalidateTagMock,
      unstable_cache: (fn: () => unknown) => fn,
    }));

    const { IMMEDIATE_REVALIDATE_PROFILE, MODELS_PUBLIC_TAG, revalidateModelTags } =
      await import("@/lib/cache/tags");
    revalidateModelTags("nvidia", "nemotron-3-5-super-vl");

    expect(revalidateTagMock).toHaveBeenCalledWith(MODELS_PUBLIC_TAG, IMMEDIATE_REVALIDATE_PROFILE);
    expect(revalidateTagMock).toHaveBeenCalledWith("company:nvidia", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("model:nemotron-3-5-super-vl", { expire: 0 });

    vi.doUnmock("next/cache");
    vi.resetModules();
  });
});
