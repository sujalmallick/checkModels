import { NextResponse, type NextRequest } from "next/server";

export function buildSecurityHeaders(): Record<string, string> {
  // Host-based enforcing CSP preserves static ISR (revalidate = 300) without
  // requiring per-request dynamic rendering for nonces. React dev mode requires
  // 'unsafe-eval' for stack reconstruction; production strictly forbids it.
  const isDev = process.env.NODE_ENV === "development";
  const scriptSrc = isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://va.vercel-scripts.com"
    : "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com";
  const csp = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://va.vercel-scripts.com https://vitals.vercel-insights.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  return {
    "Content-Security-Policy": csp,
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
}

export function proxy(_request: NextRequest) {
  void _request;
  const headers = buildSecurityHeaders();
  const res = NextResponse.next();
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
  return res;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|api/|data/|favicon.ico|icon.svg|robots.txt|sitemap.xml|rss.xml|.*\\.png$).*)",
  ],
};
