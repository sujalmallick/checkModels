import { NextResponse } from "next/server";
import { readBoundedText } from "@/lib/api/read-bounded-text";
import { z } from "zod";
import { getAdminSession, isValidSameOrigin } from "@/lib/auth/admin";
import {
  ALLOWED_KINDS,
  approveStagedChange,
  rejectStagedChange,
  StagingReviewError,
} from "@/lib/db/staging-review";
import { logError, trackSecuritySpike } from "@/lib/logging";
import { getAdminRateLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export const AdminReviewActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("approve"),
      kind: z.enum(ALLOWED_KINDS).optional(),
      tier: z.string().trim().min(1).max(32).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reject"),
      reason: z.string().trim().max(300).optional(),
    })
    .strict(),
]);

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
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

  const rl = await getAdminRateLimiter().check(`admin:${session.githubId}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many admin actions. Please slow down." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.resetSeconds),
        },
      },
    );
  }

  const { id: rawId } = await context.params;
  if (!/^\d+$/.test(rawId)) {
    return NextResponse.json(
      { error: "Invalid staging change ID." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) {
    return NextResponse.json(
      { error: "Invalid staging change ID." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json(
      { error: "Content-Type must be application/json." },
      { status: 415, headers: { "Cache-Control": "no-store" } },
    );
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > 32 * 1024) {
    return NextResponse.json(
      { error: "Payload too large." },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  const readRes = await readBoundedText(request, 32 * 1024);
  if (!readRes.ok) {
    return NextResponse.json(
      { error: readRes.reason === "too_large" ? "Payload too large." : "Unable to read body." },
      {
        status: readRes.reason === "too_large" ? 413 : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(readRes.text);
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = AdminReviewActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid action payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    if (parsed.data.action === "approve") {
      await approveStagedChange({
        id,
        actorGithubId: session.githubId,
        kind: parsed.data.kind,
        tier: parsed.data.tier,
      });
      return NextResponse.json(
        { ok: true, id, state: "approved" },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    await rejectStagedChange({
      id,
      actorGithubId: session.githubId,
      reason: parsed.data.reason,
    });
    return NextResponse.json(
      { ok: true, id, state: "rejected" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof StagingReviewError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: { "Cache-Control": "no-store" } },
      );
    }
    logError("admin_staging_action_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json(
      { error: "Failed to process review action." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
