import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const ADMIN_SESSION_COOKIE = "cm_admin_session";
export const OAUTH_STATE_COOKIE = "cm_oauth_state";
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

export interface AdminSession {
  githubId: string;
  login: string;
  exp: number;
}

export interface AdminAuthConfig {
  clientId: string;
  clientSecret: string;
  adminGithubId: string;
  sessionSecret: string;
}

function isConfiguredValue(val: string | undefined): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  return trimmed.length > 0 && !/replace[-_ ]?with|changeme|placeholder|example/i.test(trimmed);
}

/**
 * Returns GitHub OAuth + session config, or null when any required env var is missing.
 * Fails closed: admin access is completely disabled unless all vars are configured.
 */
export function getAdminAuthConfig(): AdminAuthConfig | null {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  const adminGithubId = process.env.ADMIN_GITHUB_ID;
  const sessionSecret = process.env.SESSION_SECRET;

  if (
    !isConfiguredValue(clientId) ||
    !isConfiguredValue(clientSecret) ||
    !isConfiguredValue(adminGithubId) ||
    !isConfiguredValue(sessionSecret)
  ) {
    return null;
  }

  if (!/^\d+$/.test(adminGithubId.trim())) {
    return null;
  }

  if (sessionSecret.trim().length < 32) {
    return null;
  }

  return {
    clientId: clientId.trim(),
    clientSecret: clientSecret.trim(),
    adminGithubId: adminGithubId.trim(),
    sessionSecret: sessionSecret.trim(),
  };
}

function signHmac(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function createOAuthState(): string {
  return randomBytes(24).toString("base64url");
}

export function createAdminSessionToken(
  githubId: string,
  login: string,
  secret: string,
  ttlMs = SESSION_TTL_MS,
): string {
  const payload: AdminSession = {
    githubId: String(githubId),
    login: login.slice(0, 64),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signHmac(encoded, secret);
  return `${encoded}.${sig}`;
}

export function verifyAdminSessionToken(
  token: string | undefined,
  secret: string,
  expectedAdminGithubId: string,
): AdminSession | null {
  if (!token || !secret || !expectedAdminGithubId) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = signHmac(encoded, secret);
  if (!safeEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as Partial<AdminSession>;
    if (
      typeof parsed.githubId !== "string" ||
      typeof parsed.login !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (Date.now() >= parsed.exp) return null;
    if (!safeEqual(parsed.githubId, expectedAdminGithubId)) return null;
    return {
      githubId: parsed.githubId,
      login: parsed.login,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function getCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const config = getAdminAuthConfig();
  if (!config) return null;
  const store = await cookies();
  const token = store.get(ADMIN_SESSION_COOKIE)?.value;
  return verifyAdminSessionToken(token, config.sessionSecret, config.adminGithubId);
}

function getAllowedRequestOrigins(requestUrl: URL): Set<string> {
  const allowed = new Set<string>([requestUrl.origin.toLowerCase()]);
  const configured = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.SITE_URL,
    "https://checkmodels.dev",
  ];
  for (const raw of configured) {
    if (!raw) continue;
    try {
      allowed.add(new URL(raw.trim()).origin.toLowerCase());
    } catch {
      // Ignore malformed env origin
    }
  }
  if (process.env.VERCEL_URL) {
    try {
      allowed.add(new URL(`https://${process.env.VERCEL_URL.trim()}`).origin.toLowerCase());
    } catch {
      // Ignore malformed VERCEL_URL
    }
  }
  if (process.env.NODE_ENV !== "production") {
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }
  return allowed;
}

/**
 * Verifies same-origin (including protocol) for state-changing admin API requests (CSRF defense in depth).
 */
export function isValidSameOrigin(request: Request): boolean {
  const originHeader = request.headers.get("origin");
  if (!originHeader) return false;

  let origin: string;
  try {
    origin = new URL(originHeader).origin.toLowerCase();
  } catch {
    return false;
  }

  const requestUrl = new URL(request.url);
  const resolvedOrigin = resolveRequestOrigin(request).toLowerCase();
  return origin === resolvedOrigin || origin === requestUrl.origin.toLowerCase();
}

/**
 * Resolves the external request origin safely behind reverse proxies,
 * validating x-forwarded-proto and x-forwarded-host / host against an explicit allowlist
 * before falling back to request.url.origin.
 */
export function resolveRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const allowed = getAllowedRequestOrigins(url);
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : url.protocol === "https:"
        ? "https"
        : "http";

  const rawHost = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "")
    .split(",")[0]
    ?.trim();

  if (rawHost && !/[\s/@\\?#]/.test(rawHost)) {
    try {
      const candidate = new URL(`${proto}://${rawHost}`);
      if (
        !candidate.username &&
        !candidate.password &&
        candidate.hostname &&
        allowed.has(candidate.origin.toLowerCase())
      ) {
        return candidate.origin;
      }
    } catch {
      // Fall back to request.url origin
    }
  }

  return url.origin;
}
