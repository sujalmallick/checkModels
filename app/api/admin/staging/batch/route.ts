import { NextResponse } from "next/server";
import { readBoundedText } from "@/lib/api/read-bounded-text";
import { z } from "zod";
import { getAdminSession, isValidSameOrigin } from "@/lib/auth/admin";
import {
  approveStagedChange,
  createStagingReviewPool,
  rejectStagedChange,
  revalidatePublicModelsCache,
  StagingReviewError,
} from "@/lib/db/staging-review";
import { logError, trackSecuritySpike } from "@/lib/logging";
import { getAdminRateLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const BATCH_DEADLINE_MS = 45_000;

export const AdminBatchActionSchema = z
  .object({
    action: z.enum(["approve", "reject"]),
    ids: z.array(z.number().int().min(1).max(2_147_483_647)).min(1).max(50),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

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

  const rl = await getAdminRateLimiter().check(`admin-batch:${session.githubId}`);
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

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json(
      { error: "Content-Type must be application/json." },
      { status: 415, headers: { "Cache-Control": "no-store" } },
    );
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > 64 * 1024) {
    return NextResponse.json(
      { error: "Payload too large." },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  const readRes = await readBoundedText(request, 64 * 1024);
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

  const parsed = AdminBatchActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid batch action payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids));
  const succeeded: number[] = [];
  const failed: Array<{ id: number; error: string; statusCode?: number }> = [];

  let sharedPool: ReturnType<typeof createStagingReviewPool>;
  try {
    sharedPool = createStagingReviewPool();
  } catch (err) {
    if (err instanceof StagingReviewError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: { "Cache-Control": "no-store" } },
      );
    }
    logError("admin_batch_pool_init_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json(
      { error: "Database service unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const deadlineAt = Date.now() + BATCH_DEADLINE_MS;

  try {
    for (let i = 0; i < uniqueIds.length; i += 1) {
      if (Date.now() >= deadlineAt) {
        for (let j = i; j < uniqueIds.length; j += 1) {
          const unprocessedId = uniqueIds[j];
          if (unprocessedId !== undefined) {
            failed.push({
              id: unprocessedId,
              error: "Batch request deadline exceeded; item unprocessed.",
              statusCode: 504,
            });
          }
        }
        break;
      }

      const id = uniqueIds[i];
      if (id === undefined) continue;
      try {
        if (parsed.data.action === "approve") {
          await approveStagedChange({
            id,
            actorGithubId: session.githubId,
            pool: sharedPool,
            skipRevalidate: true,
          });
        } else {
          await rejectStagedChange({
            id,
            actorGithubId: session.githubId,
            reason: parsed.data.reason,
            pool: sharedPool,
          });
        }
        succeeded.push(id);
      } catch (err) {
        if (err instanceof StagingReviewError) {
          failed.push({ id, error: err.message, statusCode: err.statusCode });
        } else {
          logError("admin_batch_item_failed", {
            id,
            message: err instanceof Error ? err.message : "unknown",
          });
          failed.push({ id, error: "Unexpected error processing item.", statusCode: 500 });
        }
      }
    }
  } finally {
    await sharedPool.end();
  }

  if (parsed.data.action === "approve" && succeeded.length > 0) {
    revalidatePublicModelsCache();
  }

  const status =
    failed.length === 0 ? 200 : succeeded.length > 0 ? 207 : (failed[0]?.statusCode ?? 422);

  return NextResponse.json(
    {
      ok: failed.length === 0,
      action: parsed.data.action,
      succeeded,
      failed: failed.map(({ id, error }) => ({ id, error })),
    },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
