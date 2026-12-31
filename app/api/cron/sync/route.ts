import { NextResponse } from "next/server";
import { logError, trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getSensitiveApiRateLimiter } from "@/lib/rate-limit";
import { SchemaDriftError, SyncAlreadyRunningError, syncLiveModels } from "@/lib/sync/live-sync";
import {
  MIN_WEBHOOK_SECRET_LENGTH,
  constantTimeEqualStrings,
  isStrongSecret,
} from "@/lib/sync/webhook";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!isStrongSecret(secret, MIN_WEBHOOK_SECRET_LENGTH)) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  return constantTimeEqualStrings(authHeader, `Bearer ${secret}`);
}

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const isLoopback = ip === "127.0.0.1" || ip === "::1";

  const unauthorized = () => {
    trackSecuritySpike("auth_401");
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  };

  // On loopback (e.g. untrusted proxy headers), verify auth before burning the
  // shared bucket so unauthenticated traffic cannot lock out the real caller.
  if (isLoopback && !isAuthorized(request)) {
    return unauthorized();
  }

  const limitStatus = await getSensitiveApiRateLimiter().check(`cron:${ip}`);
  if (!limitStatus.allowed) {
    trackSecuritySpike("rate_limit_429");
    return NextResponse.json(
      { error: "Rate limit exceeded" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(limitStatus.resetSeconds),
        },
      },
    );
  }

  if (!isLoopback && !isAuthorized(request)) {
    return unauthorized();
  }

  try {
    const result = await syncLiveModels({ trigger: "cron" });
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof SyncAlreadyRunningError) {
      return NextResponse.json(
        { error: "Sync already running" },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (err instanceof SchemaDriftError) {
      logError("cron_sync_schema_drift", {
        source: err.sourceName,
        valid: err.validCount,
        total: err.totalCount,
      });
      return NextResponse.json(
        { error: "Upstream schema drift detected; sync aborted safely" },
        { status: 422, headers: { "Cache-Control": "no-store" } },
      );
    }
    logError("cron_sync_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json(
      { error: "Sync failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
