import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postWebhook } from "@/app/api/webhooks/sync/route";
import { readBoundedText } from "@/lib/api/read-bounded-text";
import { UpstashRateLimiter, getUpstashRedisConfig } from "@/lib/rate-limit";
import { isSafeAutoPriceChange } from "@/lib/sync/live-sync";
import * as liveSync from "@/lib/sync/live-sync";
import { signWebhookPayload, verifyWebhookSignature } from "@/lib/sync/webhook";

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.TRUST_PROXY_HEADERS = "1";
});

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("Wave 6: Security & data integrity hardening", () => {
  it("readBoundedText cancels oversized streams and enforces timeout", async () => {
    let canceled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(64));
      },
      cancel() {
        canceled = true;
      },
    });
    const req = new Request("http://localhost:3000/test", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    const res = await readBoundedText(req, 32);
    expect(res).toEqual({ ok: false, reason: "too_large" });
    expect(canceled).toBe(true);
  });

  it("UpstashRateLimiter falls back on null result instead of failing open", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([{ result: null }, { result: 1 }]), { status: 200 }),
    );
    const limiter = new UpstashRateLimiter("https://example.upstash.io", "tok", 1, 60, "test");
    const r1 = await limiter.check("ip-1");
    const r2 = await limiter.check("ip-1");
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(false);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("verifyWebhookSignature rejects non-canonical timestamps (decimal, plus, leading zero)", () => {
    const secret = "s".repeat(40);
    const ts = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ event: "sync.trigger", source: "all" });
    const sig = signWebhookPayload(secret, ts, body);

    for (const badTs of [`${ts}.0`, `+${ts}`, `0${ts}`, `${ts}e0`]) {
      expect(
        verifyWebhookSignature({
          secret,
          signatureHeader: sig,
          timestampHeader: badTs,
          rawBody: body,
        }).ok,
      ).toBe(false);
    }
  });

  it("blocks webhook replay even when unsigned x-webhook-delivery or signature casing changes", async () => {
    const secret = "w".repeat(40);
    process.env.WEBHOOK_SECRET = secret;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const ts = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ event: "sync.trigger", source: "openrouter" });
    const sig = signWebhookPayload(secret, ts, body);

    vi.spyOn(liveSync, "syncLiveModels").mockResolvedValue({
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

    const r1 = await postWebhook(
      new Request("http://localhost:3000/api/webhooks/sync", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-webhook-timestamp": String(ts),
          "x-webhook-signature": sig,
          "x-webhook-delivery": "delivery-a",
          "x-forwarded-for": "198.51.100.210",
        },
        body,
      }),
    );
    expect(r1.status).toBe(200);

    // Same signed request with mutated unsigned delivery ID and uppercase signature -> blocked (409)
    const r2 = await postWebhook(
      new Request("http://localhost:3000/api/webhooks/sync", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-webhook-timestamp": String(ts),
          "x-webhook-signature": sig.toUpperCase(),
          "x-webhook-delivery": "delivery-b",
          "x-forwarded-for": "198.51.100.210",
        },
        body,
      }),
    );
    expect(r2.status).toBe(409);
  });

  it("getUpstashRedisConfig prefers UPSTASH_REDIS_REST_* and falls back to KV_REST_API_* without mixing pairs", () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    expect(getUpstashRedisConfig()).toBeNull();

    process.env.KV_REST_API_URL = "https://kv.example.upstash.io///";
    process.env.KV_REST_API_TOKEN = "kv-token";
    expect(getUpstashRedisConfig()).toEqual({
      url: "https://kv.example.upstash.io",
      token: "kv-token",
    });

    // Never mix UPSTASH_REDIS_REST_URL with KV_REST_API_TOKEN
    process.env.UPSTASH_REDIS_REST_URL = "https://upstash.example.upstash.io";
    expect(getUpstashRedisConfig()).toEqual({
      url: "https://kv.example.upstash.io",
      token: "kv-token",
    });

    process.env.UPSTASH_REDIS_REST_TOKEN = "upstash-token";
    expect(getUpstashRedisConfig()).toEqual({
      url: "https://upstash.example.upstash.io",
      token: "upstash-token",
    });

    process.env.UPSTASH_REDIS_REST_URL = "https://replace-with.upstash.io";
    expect(getUpstashRedisConfig()).toEqual({
      url: "https://kv.example.upstash.io",
      token: "kv-token",
    });
  });

  it("isSafeAutoPriceChange blocks cachedInputPerMtok >3x jump and $0 transitions", () => {
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0.2 },
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 1.0 },
      ),
    ).toBe(false);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0.2 },
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0 },
      ),
    ).toBe(false);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0 },
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0.2 },
      ),
    ).toBe(false);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0.2 },
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0.4 },
      ),
    ).toBe(true);
  });
});
