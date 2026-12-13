import { NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, isValidSameOrigin } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isValidSameOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.delete(ADMIN_SESSION_COOKIE);
  return res;
}
