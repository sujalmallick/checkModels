import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  createAdminSessionToken,
  getAdminAuthConfig,
  getCookieOptions,
  OAUTH_STATE_COOKIE,
  resolveRequestOrigin,
} from "@/lib/auth/admin";
import { getAuthRateLimiter, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function statesMatch(a: string | null, b: string | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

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

  const url = new URL(request.url);
  const origin = resolveRequestOrigin(request);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const store = await cookies();
  const expectedState = store.get(OAUTH_STATE_COOKIE)?.value;

  if (!code || !statesMatch(state, expectedState)) {
    const res = NextResponse.redirect(`${origin}/admin?error=invalid_state`);
    res.headers.set("Cache-Control", "no-store");
    res.cookies.set(OAUTH_STATE_COOKIE, "", getCookieOptions(0));
    return res;
  }

  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: `${origin}/api/auth/github/callback`,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!tokenRes.ok) {
      throw new Error("OAuth token exchange failed");
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      throw new Error("Missing access_token");
    }

    const userRes = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "checkModels-admin",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!userRes.ok) {
      throw new Error("Failed to fetch GitHub user");
    }

    const ghUser = (await userRes.json()) as { id?: number; login?: string };
    const userId = ghUser.id != null ? String(ghUser.id) : "";

    const { safeEqual } = await import("@/lib/auth/admin");
    if (!safeEqual(userId, config.adminGithubId)) {
      const denied = NextResponse.redirect(`${origin}/admin?error=forbidden`);
      denied.headers.set("Cache-Control", "no-store");
      denied.cookies.set(OAUTH_STATE_COOKIE, "", getCookieOptions(0));
      denied.cookies.set(ADMIN_SESSION_COOKIE, "", getCookieOptions(0));
      return denied;
    }

    const sessionToken = createAdminSessionToken(
      userId,
      ghUser.login ?? "admin",
      config.sessionSecret,
    );

    const res = NextResponse.redirect(`${origin}/admin`);
    res.headers.set("Cache-Control", "no-store");
    res.cookies.set(OAUTH_STATE_COOKIE, "", getCookieOptions(0));
    res.cookies.set(ADMIN_SESSION_COOKIE, sessionToken, getCookieOptions(4 * 60 * 60));
    return res;
  } catch {
    const errRes = NextResponse.redirect(`${origin}/admin?error=oauth_failed`);
    errRes.headers.set("Cache-Control", "no-store");
    errRes.cookies.set(OAUTH_STATE_COOKIE, "", getCookieOptions(0));
    return errRes;
  }
}
