import { NextResponse } from "next/server";
import { logError, trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getSensitiveApiRateLimiter } from "@/lib/rate-limit";
import { SyncAlreadyRunningError, syncLiveModels } from "@/lib/sync/live-sync";
import { constantTimeEqualStrings } from "@/lib/sync/webhook";

export const dynamic = "force-dynamic";

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || /replace[-_ ]?with|changeme|placeholder/i.test(secret)) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  return constantTimeEqualStrings(authHeader, `Bearer ${secret}`);
}

export async function GET(request: Request) {
  const ip = getClientIp(request);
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

  if (!isAuthorized(request)) {
    trackSecuritySpike("auth_401");
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const result = await syncLiveModels();
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof SyncAlreadyRunningError) {
      return NextResponse.json(
        { error: "Sync already running" },
        { status: 409, headers: { "Cache-Control": "no-store" } },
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
