import { afterEach, describe, expect, it, vi } from "vitest";
import * as adminAuth from "@/lib/auth/admin";
import * as liveSync from "@/lib/sync/live-sync";
import { POST as postStagingAction } from "@/app/api/admin/staging/[id]/route";
import {
  AdminBatchActionSchema,
  POST as postStagingBatch,
} from "@/app/api/admin/staging/batch/route";
import { POST as postAdminSync } from "@/app/api/admin/sync/route";
import { POST as postWebhook } from "@/app/api/webhooks/sync/route";
import * as dbModule from "@/lib/db";
import { companies, models, prices, sources, stagingChanges } from "@/lib/db/schema";
import { isSafeAutoPriceChange } from "@/lib/sync/live-sync";
import {
  MIN_WEBHOOK_SECRET_LENGTH,
  isStrongSecret,
  processWebhookPayload,
  signWebhookPayload,
  verifyWebhookSignature,
} from "@/lib/sync/webhook";

const originalEnv = { ...process.env };

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("Wave 1 hardening: admin endpoints, secrets, replay & integrity", () => {
  it("returns 503 JSON + no-store when DATABASE_WRITE_URL is missing on batch endpoint", async () => {
    delete process.env.DATABASE_WRITE_URL;
    vi.spyOn(adminAuth, "getAdminSession").mockResolvedValue({
      githubId: "12345678",
      login: "owner",
      exp: Date.now() + 60_000,
    });
    vi.spyOn(adminAuth, "isValidSameOrigin").mockReturnValue(true);

    const res = await postStagingBatch(
      new Request("http://localhost:3000/api/admin/staging/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ action: "approve", ids: [1] }),
      }),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("Write database is not configured on this server.");
  });

  it("rejects int4 overflow and non-canonical numeric IDs with 400", async () => {
    vi.spyOn(adminAuth, "getAdminSession").mockResolvedValue({
      githubId: "12345678",
      login: "owner",
      exp: Date.now() + 60_000,
    });
    vi.spyOn(adminAuth, "isValidSameOrigin").mockReturnValue(true);

    for (const badId of ["1e2", "0x10", "2147483648", "0", "-5", "abc"]) {
      const res = await postStagingAction(
        new Request(`http://localhost:3000/api/admin/staging/${badId}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            origin: "http://localhost:3000",
          },
          body: JSON.stringify({ action: "approve" }),
        }),
        { params: Promise.resolve({ id: badId }) },
      );
      expect(res.status).toBe(400);
    }

    expect(
      AdminBatchActionSchema.safeParse({ action: "approve", ids: [2_147_483_648] }).success,
    ).toBe(false);
    expect(
      AdminBatchActionSchema.safeParse({ action: "approve", ids: [2_147_483_647] }).success,
    ).toBe(true);
  });

  it("maps SyncAlreadyRunningError to 409 and SchemaDriftError to 422 on /api/admin/sync", async () => {
    vi.spyOn(adminAuth, "getAdminSession").mockResolvedValue({
      githubId: "12345678",
      login: "owner",
      exp: Date.now() + 60_000,
    });
    vi.spyOn(adminAuth, "isValidSameOrigin").mockReturnValue(true);

    vi.spyOn(liveSync, "syncLiveModels").mockRejectedValueOnce(
      new liveSync.SyncAlreadyRunningError(),
    );
    const conflictRes = await postAdminSync(
      new Request("http://localhost:3000/api/admin/sync", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      }),
    );
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.headers.get("Cache-Control")).toBe("no-store");

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(liveSync, "syncLiveModels").mockRejectedValueOnce(
      new liveSync.SchemaDriftError("OpenRouter", 1, 10),
    );
    const driftRes = await postAdminSync(
      new Request("http://localhost:3000/api/admin/sync", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      }),
    );
    expect(driftRes.status).toBe(422);
    expect(driftRes.headers.get("Cache-Control")).toBe("no-store");
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("admin_sync_schema_drift"));
  });

  it("enforces MIN_WEBHOOK_SECRET_LENGTH = 32 on webhook secrets", () => {
    expect(MIN_WEBHOOK_SECRET_LENGTH).toBe(32);
    expect(isStrongSecret("short-secret", MIN_WEBHOOK_SECRET_LENGTH)).toBe(false);
    expect(isStrongSecret("a".repeat(32), MIN_WEBHOOK_SECRET_LENGTH)).toBe(true);

    const nowSec = 1_760_000_000;
    const rawBody = JSON.stringify({ event: "sync.trigger", source: "all" });
    const shortSecret = "s".repeat(18);
    const sig = signWebhookPayload(shortSecret, nowSec, rawBody);
    expect(
      verifyWebhookSignature({
        secret: shortSecret,
        signatureHeader: sig,
        timestampHeader: String(nowSec),
        rawBody,
        nowMs: nowSec * 1000,
      }),
    ).toEqual({ ok: false, reason: "weak_secret" });
  });

  it("releases webhook replay key on transient 409/500 and omits raw Zod issues on 400", async () => {
    const secret = "w".repeat(40);
    process.env.WEBHOOK_SECRET = secret;
    process.env.TRUST_PROXY_HEADERS = "1";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const ts = Math.floor(Date.now() / 1000);

    // Invalid payload omits raw Zod issues
    const badBody = JSON.stringify({ event: "sync.trigger", badKey: true });
    const badRes = await postWebhook(
      new Request("http://localhost:3000/api/webhooks/sync", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-webhook-timestamp": String(ts),
          "x-webhook-signature": signWebhookPayload(secret, ts, badBody),
          "x-webhook-delivery": "deliv-invalid-1",
          "x-forwarded-for": "198.51.100.120",
        },
        body: badBody,
      }),
    );
    expect(badRes.status).toBe(400);
    const badJson = (await badRes.json()) as Record<string, unknown>;
    expect(badJson.issues).toBeUndefined();

    // Transient 409 releases replay key so retry can succeed
    const okBody = JSON.stringify({ event: "sync.trigger", source: "openrouter" });
    const sig = signWebhookPayload(secret, ts, okBody);
    vi.spyOn(liveSync, "syncLiveModels")
      .mockRejectedValueOnce(new liveSync.SyncAlreadyRunningError())
      .mockResolvedValueOnce({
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

    const makeReq = () =>
      new Request("http://localhost:3000/api/webhooks/sync", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-webhook-timestamp": String(ts),
          "x-webhook-signature": sig,
          "x-webhook-delivery": "deliv-retry-1",
          "x-forwarded-for": "198.51.100.121",
        },
        body: okBody,
      });

    expect((await postWebhook(makeReq())).status).toBe(409);
    expect((await postWebhook(makeReq())).status).toBe(200);
    // Once succeeded, replay is blocked
    expect((await postWebhook(makeReq())).status).toBe(409);
  });

  it("blocks cachedInputPerMtok wipe in isSafeAutoPriceChange", () => {
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0.5 },
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: null },
      ),
    ).toBe(false);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0.5 },
        { inputPerMtok: 2, outputPerMtok: 8, cachedInputPerMtok: 0.4 },
      ),
    ).toBe(true);
  });

  it("preserves existing cachedInputPerMtok when webhook stages a price jump", async () => {
    const stagedPayloads: Array<Record<string, unknown>> = [];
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
              if (table === prices) {
                return [{ inputPerMtok: "3", outputPerMtok: "15", cachedInputPerMtok: "0.3" }];
              }
              return [];
            };
            return { limit, orderBy: () => ({ limit }) };
          },
        }),
      }),
      update: () => ({ set: () => ({ where: async () => {} }) }),
      insert: (table: unknown) => ({
        values: async (vals: Record<string, unknown>) => {
          if (table === stagingChanges && vals.payload && typeof vals.payload === "object") {
            stagedPayloads.push(vals.payload as Record<string, unknown>);
          }
        },
      }),
    };

    vi.spyOn(dbModule, "createWriteDbClient").mockReturnValue({
      db: {
        transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mockTx),
      } as unknown as ReturnType<typeof dbModule.createWriteDbClient>["db"],
      client: { end: async () => {} },
    });

    const res = await processWebhookPayload({
      event: "model.update",
      sourceUrl: "https://openrouter.ai/api/v1/models",
      sourcePublisher: "OpenRouter",
      model: {
        slug: "claude-sonnet-4",
        inputPerMtok: 20, // >3x jump -> staged
        outputPerMtok: 80,
      },
    });
    expect(res.event === "model.update" && res.action).toBe("staged_price");
    expect(stagedPayloads).toHaveLength(1);
    expect(stagedPayloads[0]?.cachedInputPerMtok).toBe("0.3");
  });
});
