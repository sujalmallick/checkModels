import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession, isValidSameOrigin } from "@/lib/auth/admin";
import {
  approveStagedChange,
  rejectStagedChange,
  StagingReviewError,
} from "@/lib/db/staging-review";
import { logError } from "@/lib/logging";
import { MemoryRateLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const batchLimiter = new MemoryRateLimiter(15, 60_000);

export const AdminBatchActionSchema = z
  .object({
    action: z.enum(["approve", "reject"]),
    ids: z.array(z.number().int().positive()).min(1).max(100),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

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

  const rl = await batchLimiter.check(`admin-batch:${session.githubId}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many batch actions. Please slow down." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.resetSeconds),
        },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = AdminBatchActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid batch action payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids));
  const succeeded: number[] = [];
  const failed: Array<{ id: number; error: string }> = [];

  for (const id of uniqueIds) {
    try {
      if (parsed.data.action === "approve") {
        await approveStagedChange({ id, actorGithubId: session.githubId });
      } else {
        await rejectStagedChange({
          id,
          actorGithubId: session.githubId,
          reason: parsed.data.reason,
        });
      }
      succeeded.push(id);
    } catch (err) {
      if (err instanceof StagingReviewError) {
        failed.push({ id, error: err.message });
      } else {
        logError("admin_batch_item_failed", {
          id,
          message: err instanceof Error ? err.message : "unknown",
        });
        failed.push({ id, error: "Unexpected error processing item." });
      }
    }
  }

  return NextResponse.json(
    { ok: failed.length === 0, action: parsed.data.action, succeeded, failed },
    { headers: { "Cache-Control": "no-store" } },
  );
}
