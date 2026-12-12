import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getSensitiveApiRateLimiter } from "@/lib/rate-limit";
import { syncLiveModels } from "@/lib/sync/live-sync";

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const limitStatus = await getSensitiveApiRateLimiter().check(`cron:${ip}`);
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
    const result = await syncLiveModels({ revalidate: true });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("Scheduled live model sync failed:", err);
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
