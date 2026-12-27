import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { GET as getCronSync } from "@/app/api/cron/sync/route";
import { GET as getRssXml } from "@/app/rss.xml/route";
import { formatStarCount } from "@/lib/github/stars";
import { resetMemoryRateLimiterForTests } from "@/lib/rate-limit";
import * as liveSync from "@/lib/sync/live-sync";
import { triggerRemoteRevalidate } from "@/lib/sync/remote-revalidate";

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.stubEnv("TRUST_PROXY_HEADERS", "1");
  resetMemoryRateLimiterForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.env = { ...originalEnv };
});

describe("Wave 8: SEO routes, stars formatting, remote revalidate & cron auth matrix", () => {
  it("formatStarCount handles integers and k-notation cleanly", () => {
    expect(formatStarCount(0)).toBe("0");
    expect(formatStarCount(42)).toBe("42");
    expect(formatStarCount(999)).toBe("999");
    expect(formatStarCount(1200)).toBe("1.2k");
    expect(formatStarCount(15000)).toBe("15k");
  });

  it("robots() disallows admin and private API routes and points to sitemap", () => {
    const cfg = robots();
    expect(cfg.sitemap).toContain("/sitemap.xml");
    const rule = Array.isArray(cfg.rules) ? cfg.rules[0] : cfg.rules;
    const disallowed = Array.isArray(rule?.disallow) ? rule.disallow : [rule?.disallow];
    expect(disallowed).toContain("/admin");
    expect(disallowed).toContain("/api/admin/");
    expect(disallowed).toContain("/api/auth/");
  });

  it("sitemap() returns core public pages, companies, models, and use cases", async () => {
    const entries = await sitemap();
    const urls = entries.map((e) => e.url);
    expect(urls.some((u) => u.endsWith("/benchmarks"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/compare"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/glossary"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/changelog"))).toBe(true);
    expect(urls.some((u) => u.includes("/m/"))).toBe(true);
    expect(urls.some((u) => u.includes("/c/"))).toBe(true);
    expect(urls.some((u) => u.includes("/use/"))).toBe(true);
  });

  it("GET /rss.xml returns valid XML feed with RSS content-type", async () => {
    const res = await getRssXml();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("xml");
    const xml = await res.text();
    expect(xml).toContain("<rss");
    expect(xml).toContain("<channel>");
  });

  it("triggerRemoteRevalidate skips cleanly when env vars are missing and posts bearer token when set", async () => {
    delete process.env.REVALIDATE_URL;
    delete process.env.REVALIDATE_SECRET;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await triggerRemoteRevalidate();
    expect(fetchSpy).not.toHaveBeenCalled();

    const secret = "r".repeat(36);
    process.env.REVALIDATE_URL = "https://checkmodels.dev/api/revalidate";
    process.env.REVALIDATE_SECRET = secret;
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ revalidated: true }), { status: 200 }),
    );
    await triggerRemoteRevalidate();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://checkmodels.dev/api/revalidate");
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${secret}`);
  });

  it("/api/cron/sync handles 401/200/409/422 with a strong >=32-char CRON_SECRET", async () => {
    const secret = "c".repeat(40);
    process.env.CRON_SECRET = secret;

    const unauth = await getCronSync(
      new Request("http://localhost:3000/api/cron/sync", {
        headers: { "x-forwarded-for": "198.51.100.250" },
      }),
    );
    expect(unauth.status).toBe(401);

    const makeAuthed = () =>
      new Request("http://localhost:3000/api/cron/sync", {
        headers: {
          authorization: `Bearer ${secret}`,
          "x-forwarded-for": "198.51.100.250",
        },
      });

    vi.spyOn(liveSync, "syncLiveModels").mockResolvedValueOnce({
      stagedModels: 0,
      autoPublishedModels: 0,
      stagedPrices: 0,
      stagedScores: 0,
      autoUpdatedPrices: 0,
      autoFilledSpecs: 0,
      aaMatched: 0,
      aaVersion: null,
      droppedOpenRouter: 0,
      droppedAa: 0,
      warnings: [],
      revalidated: false,
      syncedAt: new Date().toISOString(),
    });
    expect((await getCronSync(makeAuthed())).status).toBe(200);

    vi.spyOn(liveSync, "syncLiveModels").mockRejectedValueOnce(
      new liveSync.SyncAlreadyRunningError(),
    );
    expect((await getCronSync(makeAuthed())).status).toBe(409);

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(liveSync, "syncLiveModels").mockRejectedValueOnce(
      new liveSync.SchemaDriftError("OpenRouter", 1, 10),
    );
    expect((await getCronSync(makeAuthed())).status).toBe(422);
    errSpy.mockRestore();
  });
});
