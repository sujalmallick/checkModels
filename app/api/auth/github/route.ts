import { NextResponse } from "next/server";
import {
  createOAuthState,
  getAdminAuthConfig,
  getCookieOptions,
  OAUTH_STATE_COOKIE,
  resolveRequestOrigin,
} from "@/lib/auth/admin";
import { getAuthRateLimiter, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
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

  const config = getAdminAuthConfig();
  if (!config) {
    return NextResponse.json(
      { error: "Admin OAuth is not configured on this server." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const state = createOAuthState();
  const origin = resolveRequestOrigin(request);
  const redirectUri = `${origin}/api/auth/github/callback`;

  const ghUrl = new URL("https://github.com/login/oauth/authorize");
  ghUrl.searchParams.set("client_id", config.clientId);
  ghUrl.searchParams.set("redirect_uri", redirectUri);
  ghUrl.searchParams.set("scope", "read:user");
  ghUrl.searchParams.set("state", state);

  const res = NextResponse.redirect(ghUrl);
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(OAUTH_STATE_COOKIE, state, getCookieOptions(10 * 60));
  return res;
}
