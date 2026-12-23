import { NextResponse } from "next/server";
import { logError, trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getSensitiveApiRateLimiter } from "@/lib/rate-limit";
import { SchemaDriftError } from "@/lib/sync/live-sync";
import {
  MAX_WEBHOOK_BODY_BYTES,
  WebhookPayloadSchema,
  processWebhookPayload,
  verifyWebhookSignature,
} from "@/lib/sync/webhook";

export const dynamic = "force-dynamic";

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
 * - Constant-time HMAC-SHA256 verification over `${timestamp}.${rawBody}`
 * - 300-second anti-replay window on `x-webhook-timestamp`
 * - Strict 256 KB body limit + Zod schema validation + SSRF allowlist
 */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limitStatus = await getSensitiveApiRateLimiter().check(`webhook:${ip}`);
  if (!limitStatus.allowed) {
    trackSecuritySpike("rate_limit_429");
    return noStoreJson(
      { error: "Rate limit exceeded" },
      429,
      { "Retry-After": String(limitStatus.resetSeconds) },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BODY_BYTES) {
    return noStoreJson({ error: "Payload too large" }, 413);
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return noStoreJson({ error: "Unable to read request body" }, 400);
  }

  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
    return noStoreJson({ error: "Payload too large" }, 413);
  }

  const authCheck = verifyWebhookSignature({
    secret: process.env.WEBHOOK_SECRET,
    signatureHeader: request.headers.get("x-webhook-signature"),
    timestampHeader: request.headers.get("x-webhook-timestamp"),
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
    return noStoreJson(
      { error: "Invalid webhook payload", issues: parsedPayload.error.issues.slice(0, 5) },
      400,
    );
  }

  try {
    const result = await processWebhookPayload(parsedPayload.data);
    return noStoreJson({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof SchemaDriftError) {
      logError("webhook_schema_drift", {
        source: err.sourceName,
        valid: err.validCount,
        total: err.totalCount,
      });
      return noStoreJson({ error: "Upstream schema drift detected; sync aborted safely" }, 422);
    }
    if (err instanceof Error && /allowlist|https|private|loopback/i.test(err.message)) {
      return noStoreJson({ error: "Rejected unverified sourceUrl" }, 400);
    }
    logError("webhook_sync_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return noStoreJson({ error: "Webhook processing failed" }, 500);
  }
}
