import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth/admin";
import {
  listStagedChanges,
  StagingReviewError,
  type StagingState,
} from "@/lib/db/staging-review";
import { logError } from "@/lib/logging";
import { getAdminRateLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ALLOWED_STATES = new Set<StagingState | "all">(["pending", "approved", "rejected", "all"]);

export async function GET(request: Request) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rl = await getAdminRateLimiter().check(`admin-read:${session.githubId}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many admin requests. Please slow down." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.resetSeconds),
        },
      },
    );
  }

  const rawState = new URL(request.url).searchParams.get("state") ?? "pending";
  const state = ALLOWED_STATES.has(rawState as StagingState | "all")
    ? (rawState as StagingState | "all")
    : "pending";

  try {
    const data = await listStagedChanges(state);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof StagingReviewError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: { "Cache-Control": "no-store" } },
      );
    }
    logError("admin_staging_list_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json(
      { error: "Failed to load staged changes." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
