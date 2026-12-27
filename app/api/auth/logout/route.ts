import { NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, isValidSameOrigin } from "@/lib/auth/admin";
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

  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(ADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
