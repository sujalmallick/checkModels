import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/auth/admin";
import { listStagedChanges, StagingReviewError, type StagingState } from "@/lib/db/staging-review";
import { logError, trackSecuritySpike } from "@/lib/logging";
import { getAdminRateLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ALLOWED_STATES = new Set<StagingState | "all">(["pending", "approved", "rejected", "all"]);
const DateParamSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format; expected YYYY-MM-DD.")
  .refine((value) => {
    const d = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  }, "Invalid calendar date.");

export async function GET(request: Request) {
  const session = await getAdminSession();
  if (!session) {
    trackSecuritySpike("auth_401");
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

  const searchParams = new URL(request.url).searchParams;
  const rawState = searchParams.get("state") ?? "pending";
  if (!ALLOWED_STATES.has(rawState as StagingState | "all")) {
    return NextResponse.json(
      { error: "Invalid state parameter; expected pending, approved, rejected, or all." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const state = rawState as StagingState | "all";

  const rawDate = searchParams.get("date");
  let selectedDate: string | undefined;
  if (rawDate !== null && rawDate.trim() !== "") {
    const parsedDate = DateParamSchema.safeParse(rawDate.trim());
    if (!parsedDate.success) {
      return NextResponse.json(
        { error: parsedDate.error.issues[0]?.message ?? "Invalid date parameter." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    selectedDate = parsedDate.data;
  }

  try {
    const data = await listStagedChanges(state, selectedDate);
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
