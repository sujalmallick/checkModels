import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { readBoundedText } from "@/lib/api/read-bounded-text";
import { logError, logWarn, trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getSensitiveApiRateLimiter, getUpstashRedisConfig } from "@/lib/rate-limit";
import { SchemaDriftError, SyncAlreadyRunningError } from "@/lib/sync/live-sync";
import {
  MAX_WEBHOOK_BODY_BYTES,
  MIN_WEBHOOK_SECRET_LENGTH,
  WEBHOOK_MAX_AGE_SECONDS,
  WebhookPayloadSchema,
  WebhookValidationError,
  isStrongSecret,
  processWebhookPayload,
  verifyWebhookSignature,
} from "@/lib/sync/webhook";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const REPLAY_TTL_SECONDS = WEBHOOK_MAX_AGE_SECONDS * 2 + 60;
const REPLAY_TTL_MS = REPLAY_TTL_SECONDS * 1000;
const MAX_REPLAY_ENTRIES = 2_000;
const seenDeliveries = new Map<string, number>();

function claimMemoryReplay(key: string, nowMs: number): boolean {
  for (const [k, exp] of seenDeliveries) {
    if (exp <= nowMs) seenDeliveries.delete(k);
  }
  const existingExp = seenDeliveries.get(key);
  if (existingExp && existingExp > nowMs) {
    return false;
  }
  if (seenDeliveries.size >= MAX_REPLAY_ENTRIES) {
    const oldestKey = seenDeliveries.keys().next().value;
    if (oldestKey !== undefined) seenDeliveries.delete(oldestKey);
  }
  seenDeliveries.set(key, nowMs + REPLAY_TTL_MS);
  return true;
}

type ReplayClaimResult = "claimed" | "duplicate" | "unavailable";

async function claimReplayKey(key: string, nowMs: number): Promise<ReplayClaimResult> {
  const upstash = getUpstashRedisConfig();
  if (upstash) {
    try {
      const redisKey = `webhook:replay:${key}`;
      const res = await fetch(`${upstash.url}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${upstash.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([["SET", redisKey, "1", "EX", String(REPLAY_TTL_SECONDS), "NX"]]),
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: string | null }>;
        if (!Array.isArray(data)) {
          logError("webhook_replay_upstash_invalid_payload", {
            message: "Upstash replay check returned non-array payload",
          });
        } else {
          return data[0]?.result === "OK" ? "claimed" : "duplicate";
        }
      } else {
        logError("webhook_replay_upstash_http_error", { status: res.status });
      }
    } catch (err) {
      logError("webhook_replay_upstash_claim_failed", {
        message: err instanceof Error ? err.message : "unknown",
      });
    }
  } else if (process.env.NODE_ENV === "production") {
    logError("webhook_replay_upstash_missing_in_production", {
      message: "Distributed replay store is required in production",
    });
  }

  if (process.env.NODE_ENV === "production") {
    return "unavailable";
  }

  return claimMemoryReplay(key, nowMs) ? "claimed" : "duplicate";
}

async function releaseReplayKey(key: string): Promise<void> {
  seenDeliveries.delete(key);
  const upstash = getUpstashRedisConfig();
  if (upstash) {
    try {
      const redisKey = `webhook:replay:${key}`;
      await fetch(`${upstash.url}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${upstash.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([["DEL", redisKey]]),
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
    } catch (err) {
      logError("webhook_replay_upstash_release_failed", {
        message: err instanceof Error ? err.message : "unknown",
      });
    }
  }
}

function noStoreJson(body: unknown, status: number, extraHeaders?: HeadersInit) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

/**
 * Signed inbound webhook endpoint for event-driven model ingestion & sync triggers.
 * Security:
 * - Rate-limited per IP (20 req/min via sensitive limiter)
 * - Streaming 256 KB body limit (prevents unbounded buffering before size check)
 * - Constant-time HMAC-SHA256 verification over `${timestamp}.${rawBody}`
 * - 300-second anti-replay window + delivery/signature replay deduplication
 * - Zod schema validation + SSRF allowlist
 */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limitStatus = await getSensitiveApiRateLimiter().check(`webhook:${ip}`);
  if (!limitStatus.allowed) {
    trackSecuritySpike("rate_limit_429");
    return noStoreJson({ error: "Rate limit exceeded" }, 429, {
      "Retry-After": String(limitStatus.resetSeconds),
    });
  }

  const secret = process.env.WEBHOOK_SECRET?.trim();
  const signatureHeader = request.headers.get("x-webhook-signature");
  const timestampHeader = request.headers.get("x-webhook-timestamp");
  const normalizedTs = timestampHeader?.trim() ?? "";
  const normalizedSig = signatureHeader?.trim().toLowerCase() ?? "";
  const tsNum = /^[1-9]\d*$/.test(normalizedTs) ? Number(normalizedTs) : NaN;
  const nowSec = Math.floor(Date.now() / 1000);

  // Pre-validate secret strength, header format, and timestamp window before buffering the body
  if (
    !secret ||
    !isStrongSecret(secret, MIN_WEBHOOK_SECRET_LENGTH) ||
    !Number.isSafeInteger(tsNum) ||
    Math.abs(nowSec - tsNum) > WEBHOOK_MAX_AGE_SECONDS ||
    !/^sha256=[a-f0-9]{64}$/.test(normalizedSig)
  ) {
    trackSecuritySpike("auth_401");
    return noStoreJson({ error: "Unauthorized webhook request" }, 401);
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BODY_BYTES) {
    return noStoreJson({ error: "Payload too large" }, 413);
  }

  const bodyResult = await readBoundedText(request, MAX_WEBHOOK_BODY_BYTES);
  if (!bodyResult.ok) {
    return bodyResult.reason === "too_large"
      ? noStoreJson({ error: "Payload too large" }, 413)
      : noStoreJson({ error: "Unable to read request body" }, 400);
  }
  const rawBody = bodyResult.text;

  const authCheck = verifyWebhookSignature({
    secret,
    signatureHeader: normalizedSig,
    timestampHeader: normalizedTs,
    rawBody,
  });

  if (!authCheck.ok) {
    trackSecuritySpike("auth_401");
    return noStoreJson({ error: "Unauthorized webhook request" }, 401);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return noStoreJson({ error: "Malformed JSON body" }, 400);
  }

  const parsedPayload = WebhookPayloadSchema.safeParse(parsedJson);
  if (!parsedPayload.success) {
    return noStoreJson({ error: "Invalid webhook payload" }, 400);
  }

  // Always derive the replay key from the canonical signed timestamp + lowercased signature
  // so an unsigned x-webhook-delivery header or casing/format variance cannot bypass dedupe.
  const replayKey = createHash("sha256").update(`sig:${tsNum}:${normalizedSig}`).digest("hex");
  const deliveryId = request.headers.get("x-webhook-delivery")?.trim();
  const deliveryReplayKey = deliveryId
    ? createHash("sha256").update(`id:${deliveryId}`).digest("hex")
    : null;
  const nowMs = Date.now();
  const claimResult = await claimReplayKey(replayKey, nowMs);
  if (claimResult === "unavailable") {
    return noStoreJson({ error: "Replay protection service unavailable" }, 503);
  }
  if (claimResult === "duplicate") {
    return noStoreJson({ error: "Duplicate webhook delivery" }, 409);
  }
  if (deliveryReplayKey) {
    const deliveryClaimResult = await claimReplayKey(deliveryReplayKey, nowMs);
    if (deliveryClaimResult !== "claimed") {
      await releaseReplayKey(replayKey);
      if (deliveryClaimResult === "unavailable") {
        return noStoreJson({ error: "Replay protection service unavailable" }, 503);
      }
      return noStoreJson({ error: "Duplicate webhook delivery" }, 409);
    }
  }

  const releaseAllReplayKeys = async () => {
    await releaseReplayKey(replayKey);
    if (deliveryReplayKey) await releaseReplayKey(deliveryReplayKey);
  };

  try {
    const result = await processWebhookPayload(parsedPayload.data);
    return noStoreJson({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof SchemaDriftError) {
      await releaseAllReplayKeys();
      logError("webhook_schema_drift", {
        source: err.sourceName,
        valid: err.validCount,
        total: err.totalCount,
      });
      return noStoreJson({ error: "Upstream schema drift detected; sync aborted safely" }, 422);
    }
    if (err instanceof SyncAlreadyRunningError) {
      await releaseAllReplayKeys();
      return noStoreJson({ error: "Another sync is already running" }, 409);
    }
    if (err instanceof WebhookValidationError) {
      logWarn("webhook_validation_error", {
        message: err.message,
        statusCode: err.statusCode,
      });
      return noStoreJson({ error: "Invalid sourceUrl" }, err.statusCode);
    }
    await releaseAllReplayKeys();
    logError("webhook_sync_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return noStoreJson({ error: "Webhook processing failed" }, 500);
  }
}
