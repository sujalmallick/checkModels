import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth/admin";
import { listOperationsOverview } from "@/lib/db/rollback";
import { logError } from "@/lib/logging";
import { getAdminRateLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rl = await getAdminRateLimiter().check(`admin-ops:${session.githubId}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests." },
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
    const overview = await listOperationsOverview();
    return NextResponse.json(overview, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logError("admin_ops_load_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json(
      { error: "Failed to load operations overview." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
