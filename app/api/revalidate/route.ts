import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { IMMEDIATE_REVALIDATE_PROFILE, MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getSensitiveApiRateLimiter } from "@/lib/rate-limit";
import {
  MIN_WEBHOOK_SECRET_LENGTH,
  constantTimeEqualStrings,
  isStrongSecret,
} from "@/lib/sync/webhook";

export const dynamic = "force-dynamic";

function isAuthorized(request: Request): boolean {
  const secret = process.env.REVALIDATE_SECRET?.trim();
  if (!isStrongSecret(secret, MIN_WEBHOOK_SECRET_LENGTH)) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  return constantTimeEqualStrings(authHeader, `Bearer ${secret}`);
}

/**
 * Protected cache-invalidation endpoint used by `npm run review` after
 * approving staged changes. Ignores request body and revalidates only public model tags.
 */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const isLoopback = ip === "127.0.0.1" || ip === "::1";

  const unauthorized = () => {
    trackSecuritySpike("auth_401");
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  };

  // On loopback (e.g. untrusted proxy headers), verify auth before burning the
  // shared bucket so unauthenticated traffic cannot lock out the real caller.
  if (isLoopback && !isAuthorized(request)) {
    return unauthorized();
  }

  const limitStatus = await getSensitiveApiRateLimiter().check(`revalidate:${ip}`);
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

  if (!isLoopback && !isAuthorized(request)) {
    return unauthorized();
  }

  try {
    revalidateTag(MODELS_PUBLIC_TAG, IMMEDIATE_REVALIDATE_PROFILE);
  } catch {
    // No incremental cache in unit-test environment
  }

  return NextResponse.json(
    { ok: true, revalidated: [MODELS_PUBLIC_TAG] },
    { headers: { "Cache-Control": "no-store" } },
  );
}
