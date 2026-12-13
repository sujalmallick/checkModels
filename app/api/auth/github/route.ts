import { NextResponse } from "next/server";
import {
  createOAuthState,
  getAdminAuthConfig,
  getCookieOptions,
  OAUTH_STATE_COOKIE,
} from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const config = getAdminAuthConfig();
  if (!config) {
    return NextResponse.json(
      { error: "Admin OAuth is not configured on this server." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const state = createOAuthState();
  const origin = new URL(request.url).origin;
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
