import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession, isValidSameOrigin } from "@/lib/auth/admin";
import { RollbackError, rollbackPublishSnapshot } from "@/lib/db/rollback";
import { logError, trackSecuritySpike } from "@/lib/logging";
import { getAdminRateLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY_BYTES = 16 * 1024;

export const AdminRollbackSchema = z
  .object({
    snapshotId: z.number().int().min(1).max(2_147_483_647),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

function noStoreJson(body: unknown, status: number, extraHeaders?: HeadersInit) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session) {
    trackSecuritySpike("auth_401");
    return noStoreJson({ error: "Unauthorized" }, 401);
  }

  if (!isValidSameOrigin(request)) {
    trackSecuritySpike("csrf_403");
    return noStoreJson({ error: "Invalid request origin." }, 403);
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return noStoreJson({ error: "Content-Type must be application/json." }, 415);
  }

  const rl = await getAdminRateLimiter().check(`admin-rollback:${session.githubId}`);
  if (!rl.allowed) {
    return noStoreJson({ error: "Too many rollback requests. Please slow down." }, 429, {
      "Retry-After": String(rl.resetSeconds),
    });
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return noStoreJson({ error: "Payload too large." }, 413);
  }

  let rawBody: string | null;
  try {
    rawBody = await readBoundedText(request, MAX_BODY_BYTES);
  } catch {
    return noStoreJson({ error: "Unable to read request body." }, 400);
  }
  if (rawBody === null) {
    return noStoreJson({ error: "Payload too large." }, 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return noStoreJson({ error: "Invalid JSON body." }, 400);
  }

  const parsed = AdminRollbackSchema.safeParse(body);
  if (!parsed.success) {
    return noStoreJson({ error: "Invalid rollback payload." }, 400);
  }

  try {
    const result = await rollbackPublishSnapshot({
      snapshotId: parsed.data.snapshotId,
      actorGithubId: session.githubId,
      reason: parsed.data.reason,
    });
    return noStoreJson({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof RollbackError) {
      return noStoreJson({ error: err.message }, err.statusCode);
    }
    logError("admin_rollback_failed", {
      snapshotId: parsed.data.snapshotId,
      message: err instanceof Error ? err.message : "unknown",
    });
    return noStoreJson({ error: "Rollback failed." }, 500);
  }
}
