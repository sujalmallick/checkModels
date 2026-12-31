import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getAuthGithub } from "@/app/api/auth/github/route";
import { GET as getAuthGithubCallback } from "@/app/api/auth/github/callback/route";
import { POST as postAuthLogout } from "@/app/api/auth/logout/route";
import { GET as getCronSync } from "@/app/api/cron/sync/route";
import { POST as postRevalidate } from "@/app/api/revalidate/route";
import { GET as getV1Models } from "@/app/api/v1/models/route";
import { resolveRequestOrigin } from "@/lib/auth/admin";
import nextConfig from "@/next.config";
import { scrubObject } from "@/lib/logging";
import {
  getAdminRateLimiter,
  getAuthRateLimiter,
  getClientIp,
  getPublicApiRateLimiter,
  MemoryRateLimiter,
  resetMemoryRateLimiterForTests,
  UpstashRateLimiter,
} from "@/lib/rate-limit";
import {
  safeJsonLdStringify,
  stripControlChars,
  validateIngestionUrl,
} from "@/lib/security/sanitize";

describe("Security baseline & hostile input tests", () => {
  beforeEach(() => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "1");
    resetMemoryRateLimiterForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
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

  it("attaches security headers and Vercel Analytics CSP directives via next.config headers()", async () => {
    const getHeaderMap = async (source: string) => {
      const rules = await nextConfig.headers!();
      const rule = rules.find((r) => r.source === source);
      expect(rule).toBeDefined();
      return new Map(rule!.headers.map((h) => [h.key.toLowerCase(), h.value]));
    };

    const pageHeaders = await getHeaderMap("/(.*)");
    const prodCsp = pageHeaders.get("content-security-policy") ?? "";
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain("https://va.vercel-scripts.com");
    expect(prodCsp).toContain("manifest-src 'self'");
    expect(prodCsp).toContain("worker-src 'none'");
    expect(prodCsp).not.toContain("'unsafe-eval'");
    expect(pageHeaders.get("strict-transport-security")).toContain("max-age=31536000");
    expect(pageHeaders.get("x-content-type-options")).toBe("nosniff");
    expect(pageHeaders.get("x-frame-options")).toBe("DENY");
    expect(pageHeaders.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(pageHeaders.get("permissions-policy")).toContain("camera=()");
    expect(pageHeaders.get("cross-origin-opener-policy")).toBe("same-origin");

    // Development mode allows 'unsafe-eval' for React callstack reconstruction only
    vi.stubEnv("NODE_ENV", "development");
    const devHeaders = await getHeaderMap("/(.*)");
    expect(devHeaders.get("content-security-policy")).toContain("'unsafe-eval'");

    vi.stubEnv("NODE_ENV", "production");
    const prodHeaders = await getHeaderMap("/(.*)");
    expect(prodHeaders.get("content-security-policy")).not.toContain("'unsafe-eval'");

    // API/data and RSS overrides must come after /(.*) to tighten CSP
    const rules = await nextConfig.headers!();
    const pageIdx = rules.findIndex((r) => r.source === "/(.*)");
    const apiIdx = rules.findIndex((r) => r.source === "/(api|data)/:path*");
    const rssIdx = rules.findIndex((r) => r.source === "/rss.xml");
    expect(apiIdx).toBeGreaterThan(pageIdx);
    expect(rssIdx).toBeGreaterThan(pageIdx);
    expect(
      rules[apiIdx]!.headers.find((h) => h.key.toLowerCase() === "content-security-policy")?.value,
    ).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(
      rules[rssIdx]!.headers.find((h) => h.key.toLowerCase() === "content-security-policy")?.value,
    ).toBe("default-src 'none'; frame-ancestors 'none'");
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

  it("extracts client IP safely without trusting spoofed leftmost x-forwarded-for or off-Vercel headers", () => {
    const prevVercel = process.env.VERCEL;
    const prevTrust = process.env.TRUST_PROXY_HEADERS;
    try {
      delete process.env.VERCEL;
      delete process.env.TRUST_PROXY_HEADERS;
      const reqOffVercel = new Request("http://localhost:3000/api/v1/models", {
        headers: {
          "x-forwarded-for": "1.2.3.4, 5.6.7.8",
          "x-real-ip": "9.9.9.9",
          "x-vercel-forwarded-for": "203.0.113.5",
        },
      });
      // Without TRUST_PROXY_HEADERS=1 or VERCEL=1, proxy headers are ignored
      expect(getClientIp(reqOffVercel)).toBe("127.0.0.1");

      process.env.TRUST_PROXY_HEADERS = "1";
      expect(getClientIp(reqOffVercel)).toBe("5.6.7.8");

      process.env.VERCEL = "1";
      expect(getClientIp(reqOffVercel)).toBe("203.0.113.5");
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
      else process.env.TRUST_PROXY_HEADERS = prevTrust;
    }

    vi.stubEnv("TRUST_PROXY_HEADERS", "1");
    const reqWithXffOnly = new Request("http://localhost:3000/api/v1/models", {
      headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.2" },
    });
    expect(getClientIp(reqWithXffOnly)).toBe("198.51.100.2");

    const reqInvalidIp = new Request("http://localhost:3000/api/v1/models", {
      headers: { "x-forwarded-for": "not-an-ip-address" },
    });
    expect(getClientIp(reqInvalidIp)).toBe("127.0.0.1");
  });

  it("prunes expired buckets in MemoryRateLimiter to bound memory", async () => {
    const limiter = new MemoryRateLimiter(10, -1);
    for (let i = 0; i < 1050; i++) {
      await limiter.check(`ip-${i}`);
    }
    expect(limiter.bucketCount).toBeLessThan(100);
  });

  it("rate-limits /api/cron/sync after 20 requests per minute with 429", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < 20; i++) {
      const res = await getCronSync(
        new Request("http://localhost:3000/api/cron/sync", {
          headers: { "x-forwarded-for": "198.51.100.42" },
        }),
      );
      expect(res.status).toBe(401);
    }
    const blocked = await getCronSync(
      new Request("http://localhost:3000/api/cron/sync", {
        headers: { "x-forwarded-for": "198.51.100.42" },
      }),
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("security_spike_detected"));
  });

  it("returns 401 on unauthenticated loopback requests without exhausting shared bucket", async () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    vi.stubEnv("VERCEL", "");
    const secret = "s".repeat(40);
    vi.stubEnv("REVALIDATE_SECRET", secret);
    vi.stubEnv("CRON_SECRET", secret);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    for (let i = 0; i < 25; i++) {
      const cronRes = await getCronSync(new Request("http://localhost:3000/api/cron/sync"));
      expect(cronRes.status).toBe(401);

      const revRes = await postRevalidate(
        new Request("http://localhost:3000/api/revalidate", { method: "POST" }),
      );
      expect(revRes.status).toBe(401);
    }

    // Shared loopback bucket must still be untouched for an authorized caller
    const okRev = await postRevalidate(
      new Request("http://localhost:3000/api/revalidate", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
      }),
    );
    expect(okRev.status).toBe(200);
  });

  it("falls back to MemoryRateLimiter when Upstash fails with a network error without leaking secrets", async () => {
    const secretToken = "upstash-super-secret-token-123";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("connect ECONNREFUSED"));

    const limiter = new UpstashRateLimiter(
      "https://example.upstash.io",
      secretToken,
      2,
      60,
      "ratelimit:test",
    );

    const r1 = await limiter.check("client-1");
    const r2 = await limiter.check("client-1");
    const r3 = await limiter.check("client-1");

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(errorSpy).toHaveBeenCalled();

    const logged = errorSpy.mock.calls.map((c) => JSON.stringify(c)).join("\n");
    expect(logged).toContain("upstash_rate_limit_failed");
    expect(logged).not.toContain(secretToken);
  });

  it("falls back to MemoryRateLimiter when Upstash returns a non-OK HTTP status", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Service Unavailable", { status: 503 }),
    );

    const limiter = new UpstashRateLimiter(
      "https://example.upstash.io",
      "token-xyz",
      2,
      60,
      "ratelimit:test",
    );

    expect((await limiter.check("client-2")).allowed).toBe(true);
    expect((await limiter.check("client-2")).allowed).toBe(true);
    expect((await limiter.check("client-2")).allowed).toBe(false);
    expect(errorSpy).toHaveBeenCalledTimes(3);
  });

  it("rate-limits OAuth and logout routes after 20 requests with 429 and no-store", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("GITHUB_CLIENT_ID", "");
    vi.stubEnv("GITHUB_CLIENT_SECRET", "");
    vi.stubEnv("ADMIN_GITHUB_ID", "");
    vi.stubEnv("SESSION_SECRET", "");

    for (let i = 0; i < 20; i++) {
      const res = await getAuthGithub(
        new Request("http://localhost:3000/api/auth/github", {
          headers: { "x-forwarded-for": "198.51.100.77" },
        }),
      );
      expect(res.status).toBe(503);
    }
    const blockedGithub = await getAuthGithub(
      new Request("http://localhost:3000/api/auth/github", {
        headers: { "x-forwarded-for": "198.51.100.77" },
      }),
    );
    expect(blockedGithub.status).toBe(429);
    expect(blockedGithub.headers.get("retry-after")).toBeTruthy();
    expect(blockedGithub.headers.get("cache-control")).toBe("no-store");

    for (let i = 0; i < 20; i++) {
      const res = await getAuthGithubCallback(
        new Request("http://localhost:3000/api/auth/github/callback", {
          headers: { "x-forwarded-for": "198.51.100.78" },
        }),
      );
      expect(res.status).toBe(503);
    }
    const blockedCallback = await getAuthGithubCallback(
      new Request("http://localhost:3000/api/auth/github/callback", {
        headers: { "x-forwarded-for": "198.51.100.78" },
      }),
    );
    expect(blockedCallback.status).toBe(429);
    expect(blockedCallback.headers.get("retry-after")).toBeTruthy();
    expect(blockedCallback.headers.get("cache-control")).toBe("no-store");

    for (let i = 0; i < 20; i++) {
      const res = await postAuthLogout(
        new Request("http://localhost:3000/api/auth/logout", {
          method: "POST",
          headers: { "x-forwarded-for": "198.51.100.79" },
        }),
      );
      expect(res.status).toBe(403);
    }
    const blockedLogout = await postAuthLogout(
      new Request("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.79" },
      }),
    );
    expect(blockedLogout.status).toBe(429);
    expect(blockedLogout.headers.get("retry-after")).toBeTruthy();
    expect(blockedLogout.headers.get("cache-control")).toBe("no-store");
  });

  it("resolves proxy-safe request origins and resets shared admin/auth limiters", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = "https://checkmodels.dev";
    try {
      const proxied = new Request("http://127.0.0.1:3000/api/auth/github", {
        headers: {
          "x-forwarded-proto": "https, http",
          "x-forwarded-host": "checkmodels.dev, proxy.internal",
        },
      });
      expect(resolveRequestOrigin(proxied)).toBe("https://checkmodels.dev");
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl;
    }

    const maliciousHost = new Request("http://localhost:3000/api/auth/github", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "evil.example/redirect",
      },
    });
    expect(resolveRequestOrigin(maliciousHost)).toBe("http://localhost:3000");

    const adminBefore = getAdminRateLimiter();
    const authBefore = getAuthRateLimiter();
    await adminBefore.check("k");
    await authBefore.check("k");
    resetMemoryRateLimiterForTests();
    expect(getAdminRateLimiter()).not.toBe(adminBefore);
    expect(getAuthRateLimiter()).not.toBe(authBefore);
  });
});
