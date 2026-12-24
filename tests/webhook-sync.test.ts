import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as webhookPost } from "@/app/api/webhooks/sync/route";
import * as dbModule from "@/lib/db";
import { companies, models, prices, sources } from "@/lib/db/schema";
import { SchemaDriftError, assertNoSchemaDrift, fetchJsonWithRetry } from "@/lib/sync/live-sync";
import {
  MAX_WEBHOOK_BODY_BYTES,
  WebhookPayloadSchema,
  processWebhookPayload,
  signWebhookPayload,
  verifyWebhookSignature,
} from "@/lib/sync/webhook";

function buildSignedWebhookRequest(
  secret: string,
  rawBody: string,
  overrides?: { timestampSec?: number; signature?: string; ip?: string },
): Request {
  const ts = overrides?.timestampSec ?? Math.floor(Date.now() / 1000);
  const sig = overrides?.signature ?? signWebhookPayload(secret, ts, rawBody);
  return new Request("http://localhost:3000/api/webhooks/sync", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-webhook-timestamp": String(ts),
      "x-webhook-signature": sig,
      "x-forwarded-for": overrides?.ip ?? "198.51.100.42",
    },
    body: rawBody,
  });
}

describe("Phase 1: HMAC webhook signature & replay protection", () => {
  const secret = "test-webhook-signing-secret-1234";

  it("verifies a valid timestamp + sha256 signature and rejects tampering/replay", () => {
    const nowMs = 1_760_000_000_000;
    const ts = Math.floor(nowMs / 1000);
    const body = JSON.stringify({ event: "sync.trigger", source: "all" });
    const sig = signWebhookPayload(secret, ts, body);

    expect(
      verifyWebhookSignature({
        secret,
        signatureHeader: sig,
        timestampHeader: String(ts),
        rawBody: body,
        nowMs,
      }),
    ).toEqual({ ok: true });

    // Tampered body
    expect(
      verifyWebhookSignature({
        secret,
        signatureHeader: sig,
        timestampHeader: String(ts),
        rawBody: body.replace("all", "openrouter"),
        nowMs,
      }),
    ).toEqual({ ok: false, reason: "signature_mismatch" });

    // Expired timestamp (>300s)
    expect(
      verifyWebhookSignature({
        secret,
        signatureHeader: sig,
        timestampHeader: String(ts - 301),
        rawBody: body,
        nowMs,
      }),
    ).toEqual({ ok: false, reason: "expired_timestamp" });

    // Missing secret fails closed
    expect(
      verifyWebhookSignature({
        secret: "",
        signatureHeader: sig,
        timestampHeader: String(ts),
        rawBody: body,
        nowMs,
      }),
    ).toEqual({ ok: false, reason: "missing_secret" });
  });

  it("rejects unauthorized, expired, malformed, and oversized webhook HTTP requests", async () => {
    const prevSecret = process.env.WEBHOOK_SECRET;
    process.env.WEBHOOK_SECRET = secret;
    try {
      const body = JSON.stringify({ event: "sync.trigger", source: "openrouter" });

      // Bad signature -> 401
      const badSigRes = await webhookPost(
        buildSignedWebhookRequest(secret, body, {
          signature: "sha256=" + "0".repeat(64),
          ip: "198.51.100.51",
        }),
      );
      expect(badSigRes.status).toBe(401);

      // Replayed / stale timestamp -> 401
      const staleRes = await webhookPost(
        buildSignedWebhookRequest(secret, body, {
          timestampSec: Math.floor(Date.now() / 1000) - 600,
          ip: "198.51.100.52",
        }),
      );
      expect(staleRes.status).toBe(401);

      // Malformed JSON -> 400
      const badJsonRes = await webhookPost(
        buildSignedWebhookRequest(secret, "{not-valid-json", { ip: "198.51.100.53" }),
      );
      expect(badJsonRes.status).toBe(400);

      // Unknown event schema -> 400
      const badSchemaRes = await webhookPost(
        buildSignedWebhookRequest(secret, JSON.stringify({ event: "evil.drop" }), {
          ip: "198.51.100.54",
        }),
      );
      expect(badSchemaRes.status).toBe(400);

      // Disallowed SSRF sourceUrl -> 400
      const ssrfPayload = JSON.stringify({
        event: "model.update",
        sourceUrl: "https://169.254.169.254/latest/meta-data",
        sourcePublisher: "Attacker",
        model: { slug: "claude-sonnet-4", inputPerMtok: 3, outputPerMtok: 15 },
      });
      const ssrfRes = await webhookPost(
        buildSignedWebhookRequest(secret, ssrfPayload, { ip: "198.51.100.55" }),
      );
      expect(ssrfRes.status).toBe(400);

      // Oversized payload -> 413
      const hugeBody = "x".repeat(MAX_WEBHOOK_BODY_BYTES + 16);
      const hugeRes = await webhookPost(
        buildSignedWebhookRequest(secret, hugeBody, { ip: "198.51.100.56" }),
      );
      expect(hugeRes.status).toBe(413);
    } finally {
      process.env.WEBHOOK_SECRET = prevSecret;
    }
  });

  it("validates strict bounds on WebhookPayloadSchema", () => {
    const valid = WebhookPayloadSchema.safeParse({
      event: "model.update",
      sourceUrl: "https://openrouter.ai/api/v1/models",
      sourcePublisher: "OpenRouter",
      model: {
        slug: "claude-sonnet-4",
        inputPerMtok: 3,
        outputPerMtok: 15,
        contextTokens: 200_000,
      },
    });
    expect(valid.success).toBe(true);

    const negativePrice = WebhookPayloadSchema.safeParse({
      event: "model.update",
      sourceUrl: "https://openrouter.ai/api/v1/models",
      sourcePublisher: "OpenRouter",
      model: {
        slug: "claude-sonnet-4",
        inputPerMtok: -1,
      },
    });
    expect(negativePrice.success).toBe(false);
  });
});

describe("Phase 1: sync retries & schema drift guard", () => {
  it("retries transient 503 responses and succeeds without retrying 404", async () => {
    const fetchMock503 = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));

    const result = await fetchJsonWithRetry(
      "https://openrouter.ai/api/v1/models",
      { Accept: "application/json" },
      { maxRetries: 2, retryDelayMs: 1, fetchImpl: fetchMock503 },
    );
    expect(result).toEqual({ data: [] });
    expect(fetchMock503).toHaveBeenCalledTimes(2);

    const fetchMock404 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("not found", { status: 404 }));

    await expect(
      fetchJsonWithRetry(
        "https://openrouter.ai/api/v1/models",
        { Accept: "application/json" },
        { maxRetries: 2, retryDelayMs: 1, fetchImpl: fetchMock404 },
      ),
    ).rejects.toThrow(/HTTP 404/);
    expect(fetchMock404).toHaveBeenCalledTimes(1);
  });

  it("throws SchemaDriftError when over 50% of a non-empty payload fails validation", () => {
    expect(() => assertNoSchemaDrift("OpenRouter", 8, 10)).not.toThrow();
    expect(() => assertNoSchemaDrift("OpenRouter", 4, 10)).toThrow(SchemaDriftError);
    expect(() => assertNoSchemaDrift("Artificial Analysis", 0, 5)).toThrow(SchemaDriftError);
  });
});

describe("Webhook DB persistence", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("marks auto-updated webhook prices with verified: webhook-sync notes", async () => {
    const insertedPrices: Array<Record<string, unknown>> = [];

    const mockTx = {
      select: () => ({
        from: (table: unknown) => ({
          where: () => {
            const limit = async () => {
              if (table === sources) return [{ id: 5 }];
              if (table === models) {
                return [
                  {
                    id: 21,
                    slug: "claude-sonnet-4",
                    name: "Claude Sonnet 4",
                    companyId: 1,
                    contextTokens: 200000,
                    maxOutputTokens: 8192,
                  },
                ];
              }
              if (table === companies) return [{ slug: "anthropic" }];
              if (table === prices) return [{ inputPerMtok: "3", outputPerMtok: "15" }];
              return [];
            };
            return { limit, orderBy: () => ({ limit }) };
          },
        }),
      }),
      update: () => ({
        set: () => ({
          where: async () => {},
        }),
      }),
      insert: (table: unknown) => ({
        values: async (vals: Record<string, unknown>) => {
          if (table === prices) insertedPrices.push(vals);
        },
      }),
    };

    vi.spyOn(dbModule, "createWriteDbClient").mockReturnValue({
      db: {
        transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx),
      } as unknown as ReturnType<typeof dbModule.createWriteDbClient>["db"],
      client: { end: async () => {} },
    });

    const result = await processWebhookPayload({
      event: "model.update",
      sourceUrl: "https://openrouter.ai/api/v1/models",
      sourcePublisher: "OpenRouter",
      model: {
        slug: "claude-sonnet-4",
        inputPerMtok: 4,
        outputPerMtok: 18,
      },
    });

    expect(result).toEqual({
      event: "model.update",
      slug: "claude-sonnet-4",
      action: "auto_updated_price",
      revalidated: false,
    });
    expect(insertedPrices).toHaveLength(1);
    expect(insertedPrices[0]?.notes).toBe("verified: webhook-sync");
  });
});
