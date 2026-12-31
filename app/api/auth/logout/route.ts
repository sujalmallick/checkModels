import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  getAdminAuthConfig,
  getCookieOptions,
  isValidSameOrigin,
  revokeAdminSessionToken,
  verifyAdminSessionToken,
} from "@/lib/auth/admin";
import { trackSecuritySpike } from "@/lib/logging";
import { getAuthRateLimiter, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const rl = await getAuthRateLimiter().check(`auth:${getClientIp(request)}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many authentication attempts. Please try again later." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.resetSeconds),
        },
      },
    );
  }

  if (!isValidSameOrigin(request)) {
    trackSecuritySpike("csrf_403");
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  let revoked = true;
  const config = getAdminAuthConfig();
  if (config) {
    const store = await cookies();
    const token = store.get(ADMIN_SESSION_COOKIE)?.value;
    const session = verifyAdminSessionToken(token, config.sessionSecret, config.adminGithubId);
    if (session) {
      revoked = await revokeAdminSessionToken(session);
    }
  }

  const res =
    !revoked && process.env.NODE_ENV === "production"
      ? NextResponse.json(
          {
            ok: false,
            revoked: false,
            error: "Session cookie cleared, but server-side revocation failed.",
          },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        )
      : NextResponse.json({ ok: true, revoked }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(ADMIN_SESSION_COOKIE, "", getCookieOptions(0));
  return res;
}
