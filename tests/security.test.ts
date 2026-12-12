import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getCronSync } from "@/app/api/cron/sync/route";
import { GET as getV1Models } from "@/app/api/v1/models/route";
import { middleware } from "@/middleware";
import { scrubObject } from "@/lib/logging";
import {
  getClientIp,
  getPublicApiRateLimiter,
  MemoryRateLimiter,
  resetMemoryRateLimiterForTests,
} from "@/lib/rate-limit";
import {
  safeJsonLdStringify,
  stripControlChars,
  validateIngestionUrl,
} from "@/lib/security/sanitize";

describe("Security baseline & hostile input tests", () => {
  beforeEach(() => {
    resetMemoryRateLimiterForTests();
  });

  it("rejects SQL metacharacters, unknown fields, and oversized query params with 400", async () => {
    const sqlRes = await getV1Models(
      new Request("http://localhost:3000/api/v1/models?company=' OR 1=1--"),
    );
    expect(sqlRes.status).toBe(400);

    const unknownRes = await getV1Models(
      new Request("http://localhost:3000/api/v1/models?unknown_param=1"),
    );
    expect(unknownRes.status).toBe(400);

    const hugeRes = await getV1Models(
      new Request(`http://localhost:3000/api/v1/models?company=${"a".repeat(100)}`),
    );
    expect(hugeRes.status).toBe(400);
  });

  it("escapes <, >, & in JSON-LD and strips control characters", () => {
    const xssPayload = { name: '</script><script>alert("xss")</script>&' };
    const serialized = safeJsonLdStringify(xssPayload);
    expect(serialized).not.toContain("<");
    expect(serialized).not.toContain(">");
    expect(serialized).toContain("\\u003c/script\\u003e");

    expect(stripControlChars("hello\u0000\u0007world")).toBe("helloworld");
  });

  it("enforces SSRF allowlist and blocks private/loopback/link-local/HTTP URLs", () => {
    expect(() => validateIngestionUrl("http://openrouter.ai/api/v1/models")).toThrow();
    expect(() => validateIngestionUrl("https://127.0.0.1/api")).toThrow();
    expect(() => validateIngestionUrl("https://169.254.169.254/latest/meta-data")).toThrow();
    expect(() => validateIngestionUrl("https://10.0.0.1/internal")).toThrow();
    expect(() => validateIngestionUrl("https://192.168.1.1/admin")).toThrow();
    expect(() => validateIngestionUrl("https://[::1]/")).toThrow();
    expect(() => validateIngestionUrl("https://localhost/api")).toThrow();
    expect(() => validateIngestionUrl("https://evil.example.com/models")).toThrow();

    const ok = validateIngestionUrl("https://openrouter.ai/api/v1/models");
    expect(ok.hostname).toBe("openrouter.ai");
  });

  it("blocks unauthenticated /admin and /api/admin requests with 401, noindex, no-store, and security headers", () => {
    const req = new NextRequest("http://localhost:3000/admin");
    const res = middleware(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("content-security-policy-report-only")).toContain(
      "frame-ancestors 'none'",
    );
    expect(res.headers.get("strict-transport-security")).toContain("max-age=31536000");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("permissions-policy")).toContain("camera=()");
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  });

  it("scrubs secrets and tokens in structured logs", () => {
    const scrubbed = scrubObject({
      database_url: "postgres://user:pass@host/db",
      authorization: "Bearer sk-secret-123",
      nested: { token: "abc", ok: "visible" },
    }) as Record<string, unknown>;

    expect(scrubbed.database_url).toBe("[REDACTED]");
    expect(scrubbed.authorization).toBe("[REDACTED]");
    expect((scrubbed.nested as Record<string, unknown>).token).toBe("[REDACTED]");
    expect((scrubbed.nested as Record<string, unknown>).ok).toBe("visible");
  });

  it("logs loudly in production when Upstash credentials are missing", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    resetMemoryRateLimiterForTests();
    const limiter = getPublicApiRateLimiter();
    expect(limiter).toBeDefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);

    errorSpy.mockRestore();
    vi.unstubAllEnvs();
    resetMemoryRateLimiterForTests();
  });

  it("extracts client IP safely without trusting spoofed leftmost x-forwarded-for", () => {
    const reqWithVercel = new Request("http://localhost:3000/api/v1/models", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
        "x-real-ip": "9.9.9.9",
        "x-vercel-forwarded-for": "203.0.113.5",
      },
    });
    expect(getClientIp(reqWithVercel)).toBe("203.0.113.5");

    const reqWithXffOnly = new Request("http://localhost:3000/api/v1/models", {
      headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.2" },
    });
    expect(getClientIp(reqWithXffOnly)).toBe("198.51.100.2");
  });

  it("prunes expired buckets in MemoryRateLimiter to bound memory", async () => {
    const limiter = new MemoryRateLimiter(10, -1);
    for (let i = 0; i < 1050; i++) {
      await limiter.check(`ip-${i}`);
    }
    expect(limiter.bucketCount).toBeLessThan(100);
  });

  it("rate-limits /api/cron/sync after 20 requests per minute with 429", async () => {
    for (let i = 0; i < 20; i++) {
      const res = await getCronSync(
        new Request("http://localhost:3000/api/cron/sync", {
          headers: { "x-real-ip": "198.51.100.42" },
        }),
      );
      expect(res.status).toBe(401);
    }
    const blocked = await getCronSync(
      new Request("http://localhost:3000/api/cron/sync", {
        headers: { "x-real-ip": "198.51.100.42" },
      }),
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });
});
