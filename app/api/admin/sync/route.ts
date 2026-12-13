import { NextResponse } from "next/server";
import { getAdminSession, isValidSameOrigin } from "@/lib/auth/admin";
import { logError } from "@/lib/logging";
import { MemoryRateLimiter } from "@/lib/rate-limit";
import { syncLiveModels } from "@/lib/sync/live-sync";

export const dynamic = "force-dynamic";

const syncLimiter = new MemoryRateLimiter(4, 5 * 60_000);

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!isValidSameOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rl = await syncLimiter.check(`admin-sync:${session.githubId}`);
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
    const result = await syncLiveModels();
    return NextResponse.json(
      { ok: true, result },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    logError("admin_sync_failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json(
      { error: "Live sync failed. Check server logs for details." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
