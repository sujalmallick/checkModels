import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { logError } from "@/lib/logging";
import { getUpstashRedisConfig } from "@/lib/rate-limit";

export const ADMIN_SESSION_COOKIE = "cm_admin_session";
export const OAUTH_STATE_COOKIE = "cm_oauth_state";
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const SESSION_TTL_SECONDS = Math.ceil(SESSION_TTL_MS / 1000);
const REVOKED_JTI_PREFIX = "admin:session:revoked:";
let revocationUnconfiguredLogged = false;

export interface AdminSession {
  githubId: string;
  login: string;
  exp: number;
  jti?: string;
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
    jti: randomUUID(),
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
      typeof parsed.exp !== "number" ||
      typeof parsed.jti !== "string" ||
      parsed.jti.length === 0 ||
      parsed.jti.length > 128
    ) {
      return null;
    }
    if (Date.now() >= parsed.exp) return null;
    if (!safeEqual(parsed.githubId, expectedAdminGithubId)) return null;
    return {
      githubId: parsed.githubId,
      login: parsed.login,
      exp: parsed.exp,
      jti: parsed.jti,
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

export async function isAdminSessionRevoked(jti: string | undefined): Promise<boolean> {
  if (!jti) return false;
  const upstash = getUpstashRedisConfig();
  if (!upstash) {
    if (process.env.NODE_ENV === "production" && !revocationUnconfiguredLogged) {
      revocationUnconfiguredLogged = true;
      logError("admin_session_revocation_unconfigured_in_production", {
        message: "Upstash Redis is not configured; admin session revocation checks are disabled.",
      });
    }
    return false;
  }

  try {
    const res = await fetch(`${upstash.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${upstash.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([["GET", `${REVOKED_JTI_PREFIX}${jti}`]]),
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      throw new Error(`Upstash revocation check failed with ${res.status}`);
    }
    const data = (await res.json()) as Array<{ result?: string | null }>;
    return Boolean(Array.isArray(data) && data[0]?.result);
  } catch (err) {
    logError("admin_session_revocation_check_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return process.env.NODE_ENV === "production";
  }
}

export async function revokeAdminSessionToken(session: AdminSession): Promise<boolean> {
  if (!session.jti) return true;
  const upstash = getUpstashRedisConfig();
  if (!upstash) return true;

  const remainingSeconds = Math.ceil((session.exp - Date.now()) / 1000);
  if (remainingSeconds <= 0) return true;
  const ttlSeconds = Math.min(SESSION_TTL_SECONDS, Math.max(1, remainingSeconds));

  try {
    const res = await fetch(`${upstash.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${upstash.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["SET", `${REVOKED_JTI_PREFIX}${session.jti}`, "1", "EX", String(ttlSeconds)],
      ]),
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      throw new Error(`Upstash revocation write failed with ${res.status}`);
    }
    return true;
  } catch (err) {
    logError("admin_session_revoke_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return false;
  }
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const config = getAdminAuthConfig();
  if (!config) return null;
  const store = await cookies();
  const token = store.get(ADMIN_SESSION_COOKIE)?.value;
  const session = verifyAdminSessionToken(token, config.sessionSecret, config.adminGithubId);
  if (!session) return null;
  if (await isAdminSessionRevoked(session.jti)) return null;
  return session;
}

function hasConfiguredProductionOrigin(): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  for (const raw of [process.env.NEXT_PUBLIC_SITE_URL, process.env.SITE_URL]) {
    if (!raw) continue;
    try {
      new URL(raw.trim());
      return true;
    } catch {
      // Ignore malformed env origin
    }
  }
  return false;
}

function getAllowedRequestOrigins(requestUrl: URL): Set<string> {
  const allowed = new Set<string>();
  if (!hasConfiguredProductionOrigin()) {
    allowed.add(requestUrl.origin.toLowerCase());
  }
  const configured = [process.env.NEXT_PUBLIC_SITE_URL, process.env.SITE_URL];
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
  const allowed = getAllowedRequestOrigins(requestUrl);
  if (!allowed.has(origin)) return false;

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
