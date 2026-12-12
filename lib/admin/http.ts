import { NextResponse } from "next/server";
import { assertSameOrigin, verifyAdminSession } from "@/lib/auth";
import { trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getSensitiveApiRateLimiter } from "@/lib/rate-limit";

export function adminJsonResponse(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export async function requireAdminRequest(
  request: Request,
  options?: { checkOrigin?: boolean },
): Promise<{ ok: true; githubId: string } | { ok: false; response: NextResponse }> {
  const ip = getClientIp(request);
  const limitStatus = await getSensitiveApiRateLimiter().check(`admin:${ip}`);
  if (!limitStatus.allowed) {
    trackSecuritySpike("rate_limit_429");
    return {
      ok: false,
      response: NextResponse.json(
        { error: { code: "rate_limited", message: "Too many admin requests." } },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex, nofollow",
            "Retry-After": String(limitStatus.resetSeconds),
          },
        },
      ),
    };
  }

  if (options?.checkOrigin && !assertSameOrigin(request)) {
    trackSecuritySpike("csrf_403");
    return {
      ok: false,
      response: adminJsonResponse(
        { error: { code: "csrf_forbidden", message: "Invalid request origin." } },
        403,
      ),
    };
  }

  const authResult = await verifyAdminSession();
  if (!authResult.ok) {
    return {
      ok: false,
      response: adminJsonResponse(
        {
          error: {
            code: authResult.status === 401 ? "unauthorized" : "forbidden",
            message: authResult.message,
          },
        },
        authResult.status,
      ),
    };
  }

  return { ok: true, githubId: authResult.githubId };
}
