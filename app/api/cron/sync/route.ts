import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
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
  if (!isAuthorized(request)) {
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
