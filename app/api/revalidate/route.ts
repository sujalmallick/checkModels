import { timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getSensitiveApiRateLimiter } from "@/lib/rate-limit";

function isAuthorized(request: Request): boolean {
  const secret = process.env.REVALIDATE_SECRET?.trim();
  if (!secret) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Protected cache-invalidation endpoint used by `npm run review` after
 * approving staged changes. Ignores request body and revalidates only public model tags.
 */
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limitStatus = await getSensitiveApiRateLimiter().check(`revalidate:${ip}`);
  if (!limitStatus.allowed) {
    trackSecuritySpike("rate_limit_429");
    return NextResponse.json(
      { error: "Rate limit exceeded" },
      { status: 429, headers: { "Retry-After": String(limitStatus.resetSeconds) } },
    );
  }

  if (!isAuthorized(request)) {
    trackSecuritySpike("auth_401");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    revalidateTag(MODELS_PUBLIC_TAG, "max");
  } catch {
    // No incremental cache in unit-test environment
  }

  return NextResponse.json({ ok: true, revalidated: [MODELS_PUBLIC_TAG] });
}
