import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getClientIp,
  MAX_MEMORY_BUCKETS,
  MemoryRateLimiter,
  resetMemoryRateLimiterForTests,
} from "@/lib/rate-limit";
import { signWebhookPayload } from "@/lib/sync/webhook";

const mockProcessWebhookPayload = vi.fn();

vi.mock("@/lib/sync/webhook", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/sync/webhook")>();
  return {
    ...actual,
    processWebhookPayload: (...args: unknown[]) => mockProcessWebhookPayload(...args),
  };
});

import { POST as postWebhookSync } from "@/app/api/webhooks/sync/route";

describe("Rate limit & webhook replay hardening", () => {
  beforeEach(() => {
    vi.useRealTimers();
    resetMemoryRateLimiterForTests();
    mockProcessWebhookPayload.mockReset();
    mockProcessWebhookPayload.mockResolvedValue({ synced: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    resetMemoryRateLimiterForTests();
  });

  describe("MemoryRateLimiter LRU eviction", () => {
    it("prunes expired entries first before evicting LRU entries at MAX_MEMORY_BUCKETS", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

      const limiter = new MemoryRateLimiter(5, 10_000);

      // Fill half the buckets at t=0, then advance past their expiry? No, fill all MAX_MEMORY_BUCKETS:
      // Insert 100 entries at t=0, then advance 6s, then insert remaining 4900 entries at t=6s.
      for (let i = 0; i < 100; i++) {
        const res = await limiter.check(`expired-${i}`);
        expect(res.allowed).toBe(true);
      }

      vi.advanceTimersByTime(6_000);

      for (let i = 0; i < MAX_MEMORY_BUCKETS - 100; i++) {
        const res = await limiter.check(`active-${i}`);
        expect(res.allowed).toBe(true);
      }
      expect(limiter.bucketCount).toBe(MAX_MEMORY_BUCKETS);

      // Advance 5s so `expired-*` (11s old > 10s window) are expired, while `active-*` (5s old) are still valid
      vi.advanceTimersByTime(5_000);

      // Adding a new key should prune the 100 expired entries without evicting any `active-*` entries
      const newRes = await limiter.check("new-after-expiry");
      expect(newRes.allowed).toBe(true);
      expect(limiter.bucketCount).toBe(MAX_MEMORY_BUCKETS - 100 + 1);
    });

    it("evicts least-recently-used active entries instead of rejecting new keys when full", async () => {
      const limiter = new MemoryRateLimiter(5, 60_000);

      for (let i = 0; i < MAX_MEMORY_BUCKETS; i++) {
        const res = await limiter.check(`key-${i}`);
        expect(res.allowed).toBe(true);
      }
      expect(limiter.bucketCount).toBe(MAX_MEMORY_BUCKETS);

      // Touch key-0 so it becomes most-recently-used; key-1 is now the LRU entry
      const touched = await limiter.check("key-0");
      expect(touched.allowed).toBe(true);
      expect(touched.remaining).toBe(3);

      // New key should succeed (not fail-closed with allowed: false) and evict key-1
      const newcomer = await limiter.check("brand-new-key");
      expect(newcomer.allowed).toBe(true);
      expect(newcomer.remaining).toBe(4);
      expect(limiter.bucketCount).toBe(MAX_MEMORY_BUCKETS);

      // key-0 was refreshed and should still have count=3 (remaining=2)
      const key0Again = await limiter.check("key-0");
      expect(key0Again.allowed).toBe(true);
      expect(key0Again.remaining).toBe(2);

      // key-1 was evicted, so checking it starts fresh with remaining=4 (and evicts key-2)
      const key1Again = await limiter.check("key-1");
      expect(key1Again.allowed).toBe(true);
      expect(key1Again.remaining).toBe(4);
    });
  });

  describe("getClientIp header precedence", () => {
    it("falls back to 127.0.0.1 when neither VERCEL nor TRUST_PROXY_HEADERS is set", () => {
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("TRUST_PROXY_HEADERS", "");
      const req = new Request("http://localhost:3000/api/v1/models", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.10",
          "x-forwarded-for": "198.51.100.1, 198.51.100.2",
          "x-real-ip": "192.0.2.50",
        },
      });
      expect(getClientIp(req)).toBe("127.0.0.1");
    });

    it("when VERCEL=1, prefers x-vercel-forwarded-for > rightmost x-forwarded-for > x-real-ip", () => {
      vi.stubEnv("VERCEL", "1");
      vi.stubEnv("TRUST_PROXY_HEADERS", "");

      const allHeaders = new Request("http://localhost:3000/api/v1/models", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.10",
          "x-forwarded-for": "198.51.100.1, 198.51.100.2",
          "x-real-ip": "192.0.2.50",
        },
      });
      expect(getClientIp(allHeaders)).toBe("203.0.113.10");

      const noVercelHeader = new Request("http://localhost:3000/api/v1/models", {
        headers: {
          "x-forwarded-for": "198.51.100.1, 198.51.100.2",
          "x-real-ip": "192.0.2.50",
        },
      });
      expect(getClientIp(noVercelHeader)).toBe("198.51.100.2");

      const onlyRealIp = new Request("http://localhost:3000/api/v1/models", {
        headers: {
          "x-real-ip": "192.0.2.50",
        },
      });
      expect(getClientIp(onlyRealIp)).toBe("192.0.2.50");
    });

    it("when TRUST_PROXY_HEADERS=1, prefers rightmost x-forwarded-for > x-real-ip and ignores x-vercel-forwarded-for", () => {
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("TRUST_PROXY_HEADERS", "1");

      const reqWithBoth = new Request("http://localhost:3000/api/v1/models", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.10",
          "x-forwarded-for": "1.2.3.4, 198.51.100.99",
          "x-real-ip": "192.0.2.50",
        },
      });
      expect(getClientIp(reqWithBoth)).toBe("198.51.100.99");

      const reqOnlyRealIp = new Request("http://localhost:3000/api/v1/models", {
        headers: {
          "x-real-ip": "192.0.2.50",
        },
      });
      expect(getClientIp(reqOnlyRealIp)).toBe("192.0.2.50");
    });
  });

  describe("Webhook replay protection fail-closed in production", () => {
    const secret = "a-very-strong-webhook-secret-key-at-least-32-chars";

    function buildSignedWebhookRequest(deliveryId?: string) {
      const ts = Math.floor(Date.now() / 1000);
      const rawBody = JSON.stringify({ event: "sync.trigger", source: "openrouter" });
      const sig = signWebhookPayload(secret, ts, rawBody);
      const headers: Record<string, string> = {
        "content-type": "application/json",
        "x-webhook-timestamp": String(ts),
        "x-webhook-signature": sig,
      };
      if (deliveryId) {
        headers["x-webhook-delivery"] = deliveryId;
      }
      return new Request("http://localhost:3000/api/webhooks/sync", {
        method: "POST",
        headers,
        body: rawBody,
      });
    }

    it("returns 503 in production when Upstash config is missing", async () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("WEBHOOK_SECRET", secret);
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
      vi.stubEnv("KV_REST_API_URL", "");
      vi.stubEnv("KV_REST_API_TOKEN", "");
      vi.spyOn(console, "error").mockImplementation(() => {});

      const res = await postWebhookSync(buildSignedWebhookRequest("deliv-missing-upstash"));
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(mockProcessWebhookPayload).not.toHaveBeenCalled();
    });

    it("returns 503 in production when Upstash returns HTTP error or network failure", async () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("WEBHOOK_SECRET", secret);
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-upstash-token-value");
      vi.spyOn(console, "error").mockImplementation(() => {});

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response("Service Unavailable", { status: 503 }),
      );
      const httpErrRes = await postWebhookSync(buildSignedWebhookRequest("deliv-http-503"));
      expect(httpErrRes.status).toBe(503);
      expect(mockProcessWebhookPayload).not.toHaveBeenCalled();

      vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("ECONNREFUSED"));
      const netErrRes = await postWebhookSync(buildSignedWebhookRequest("deliv-net-err"));
      expect(netErrRes.status).toBe(503);
      expect(mockProcessWebhookPayload).not.toHaveBeenCalled();
    });

    it("allows in-memory replay fallback in non-production and rejects duplicates with 409", async () => {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("WEBHOOK_SECRET", secret);
      vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
      vi.stubEnv("KV_REST_API_URL", "");
      vi.stubEnv("KV_REST_API_TOKEN", "");

      const req1 = buildSignedWebhookRequest("deliv-dev-1");
      const res1 = await postWebhookSync(req1);
      expect(res1.status).toBe(200);
      expect(mockProcessWebhookPayload).toHaveBeenCalledTimes(1);

      const reqDup = buildSignedWebhookRequest("deliv-dev-1");
      const resDup = await postWebhookSync(reqDup);
      expect(resDup.status).toBe(409);
      expect(mockProcessWebhookPayload).toHaveBeenCalledTimes(1);
    });
  });
});
