import { NextResponse } from "next/server";
import { getAdminSession, isValidSameOrigin } from "@/lib/auth/admin";
import { logError, trackSecuritySpike } from "@/lib/logging";
import { getAdminRateLimiter } from "@/lib/rate-limit";
import { SchemaDriftError, SyncAlreadyRunningError, syncLiveModels } from "@/lib/sync/live-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session) {
    trackSecuritySpike("auth_401");
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!isValidSameOrigin(request)) {
    trackSecuritySpike("csrf_403");
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rl = await getAdminRateLimiter().check(`admin-sync:${session.githubId}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Sync rate limit reached. Try again in a few minutes." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.resetSeconds),
        },
      },
    );
  }

  try {
    const result = await syncLiveModels({ trigger: "admin" });
    return NextResponse.json(
      { ok: true, result },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof SyncAlreadyRunningError) {
      return NextResponse.json(
        { error: "Another sync is already running." },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (err instanceof SchemaDriftError) {
      logError("admin_sync_schema_drift", {
        source: err.sourceName,
        valid: err.validCount,
        total: err.totalCount,
      });
      return NextResponse.json(
        { error: "Upstream schema drift detected; sync aborted safely." },
        { status: 422, headers: { "Cache-Control": "no-store" } },
      );
    }
    logError("admin_sync_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json(
      { error: "Live sync failed. Check server logs for details." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
