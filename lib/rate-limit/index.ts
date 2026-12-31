import { isIP } from "node:net";
import { logError } from "@/lib/logging";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

export interface RateLimiter {
  check(key: string): Promise<RateLimitResult>;
}

const DEFAULT_LIMIT = 60;
const SENSITIVE_LIMIT = 20;
const DEFAULT_WINDOW_MS = 60_000;
export const MAX_MEMORY_BUCKETS = 5000;
const PRUNE_COOLDOWN_MS = 10_000;
const MAX_RATE_LIMIT_KEY_LENGTH = 128;

export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private lastPruneAt = 0;

  constructor(
    private readonly limit = DEFAULT_LIMIT,
    private readonly windowMs = DEFAULT_WINDOW_MS,
  ) {}

  private pruneExpired(now: number) {
    this.lastPruneAt = now;
    for (const [k, v] of this.buckets.entries()) {
      if (now >= v.resetAt) {
        this.buckets.delete(k);
      }
    }
  }

  get bucketCount(): number {
    return this.buckets.size;
  }

  async check(rawKey: string): Promise<RateLimitResult> {
    const key = rawKey.slice(0, MAX_RATE_LIMIT_KEY_LENGTH);
    const now = Date.now();
    if (
      this.buckets.size >= 1000 &&
      (this.lastPruneAt === 0 || now - this.lastPruneAt >= PRUNE_COOLDOWN_MS)
    ) {
      this.pruneExpired(now);
    }

    const existing = this.buckets.get(key);

    if (!existing || now >= existing.resetAt) {
      if (existing) {
        this.buckets.delete(key);
      } else if (this.buckets.size >= MAX_MEMORY_BUCKETS) {
        // Prune expired entries first, then evict least-recently-used entries to prevent bucket-exhaustion DoS
        this.pruneExpired(now);
        while (this.buckets.size >= MAX_MEMORY_BUCKETS) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey === undefined) break;
          this.buckets.delete(oldestKey);
        }
      }
      const resetAt = now + this.windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        limit: this.limit,
        remaining: Math.max(this.limit - 1, 0),
        resetSeconds: Math.max(Math.ceil(this.windowMs / 1000), 1),
      };
    }

    existing.count += 1;
    // Refresh insertion order so active keys are not evicted before idle ones
    this.buckets.delete(key);
    this.buckets.set(key, existing);
    const allowed = existing.count <= this.limit;
    const remaining = Math.max(this.limit - existing.count, 0);
    const resetSeconds = Math.max(Math.ceil((existing.resetAt - now) / 1000), 1);

    return { allowed, limit: this.limit, remaining, resetSeconds };
  }
}

export class UpstashRateLimiter implements RateLimiter {
  private readonly fallbackLimiter: MemoryRateLimiter;

  constructor(
    private readonly restUrl: string,
    private readonly restToken: string,
    private readonly limit = DEFAULT_LIMIT,
    private readonly windowSeconds = 60,
    private readonly prefix = "ratelimit",
  ) {
    this.fallbackLimiter = new MemoryRateLimiter(limit, windowSeconds * 1000);
  }

  async check(rawKey: string): Promise<RateLimitResult> {
    const key = rawKey.slice(0, MAX_RATE_LIMIT_KEY_LENGTH);
    const nowSec = Math.floor(Date.now() / 1000);
    const bucket = Math.floor(nowSec / this.windowSeconds);
    const resetSeconds = Math.max(this.windowSeconds - (nowSec % this.windowSeconds), 1);
    const bucketKey = `${this.prefix}:${key}:${bucket}`;
    try {
      const baseUrl = this.restUrl.replace(/\/+$/, "");
      const res = await fetch(`${baseUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", bucketKey],
          ["EXPIRE", bucketKey, String(this.windowSeconds), "NX"],
        ]),
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });

      if (!res.ok) {
        throw new Error(`Upstash rate limit request failed with ${res.status}`);
      }

      const data = (await res.json()) as Array<{ result?: number | null }>;
      if (!Array.isArray(data)) {
        throw new Error("Upstash rate limit returned invalid payload");
      }
      const rawResult = data[0]?.result;
      if (rawResult === null || rawResult === undefined) {
        throw new Error("Upstash rate limit returned empty count");
      }
      const count = Number(rawResult);
      if (!Number.isFinite(count) || count <= 0) {
        throw new Error("Upstash rate limit returned non-numeric count");
      }
      return {
        allowed: count <= this.limit,
        limit: this.limit,
        remaining: Math.max(this.limit - count, 0),
        resetSeconds,
      };
    } catch (err) {
      logError("upstash_rate_limit_failed", {
        prefix: this.prefix,
        message: err instanceof Error ? err.message : "unknown",
      });
      return this.fallbackLimiter.check(key);
    }
  }
}

let sharedLimiter: RateLimiter | null = null;
let sharedSensitiveLimiter: RateLimiter | null = null;
let sharedAdminLimiter: RateLimiter | null = null;
let sharedAuthLimiter: RateLimiter | null = null;

export function getUpstashRedisConfig(): { url: string; token: string } | null {
  const isValid = (
    url: string | undefined,
    token: string | undefined,
  ): { url: string; token: string } | null => {
    const u = url?.trim();
    const t = token?.trim();
    if (!u || !t || u.includes("replace-with") || t.includes("replace-with")) {
      return null;
    }
    try {
      const parsed = new URL(u);
      if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") {
        return null;
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return null;
      }
    } catch {
      return null;
    }
    return { url: u.replace(/\/+$/, ""), token: t };
  };
  return (
    isValid(process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN) ??
    isValid(process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN)
  );
}

function createLimiter(limit: number, prefix: string): RateLimiter {
  const upstash = getUpstashRedisConfig();
  if (upstash) {
    return new UpstashRateLimiter(upstash.url, upstash.token, limit, 60, prefix);
  }
  if (process.env.NODE_ENV === "production") {
    logError("upstash_rate_limiter_missing_in_production", {
      message:
        "CRITICAL: UPSTASH_REDIS_REST_URL/TOKEN (or KV_REST_API_URL/TOKEN) is missing in production; falling back to per-instance memory limiter.",
    });
  }
  return new MemoryRateLimiter(limit, DEFAULT_WINDOW_MS);
}

export function getPublicApiRateLimiter(): RateLimiter {
  if (!sharedLimiter) {
    sharedLimiter = createLimiter(DEFAULT_LIMIT, "ratelimit:public");
  }
  return sharedLimiter;
}

export function getSensitiveApiRateLimiter(): RateLimiter {
  if (!sharedSensitiveLimiter) {
    sharedSensitiveLimiter = createLimiter(SENSITIVE_LIMIT, "ratelimit:sensitive");
  }
  return sharedSensitiveLimiter;
}

export function getAdminRateLimiter(): RateLimiter {
  if (!sharedAdminLimiter) {
    sharedAdminLimiter = createLimiter(SENSITIVE_LIMIT, "ratelimit:admin");
  }
  return sharedAdminLimiter;
}

export function getAuthRateLimiter(): RateLimiter {
  if (!sharedAuthLimiter) {
    sharedAuthLimiter = createLimiter(SENSITIVE_LIMIT, "ratelimit:auth");
  }
  return sharedAuthLimiter;
}

export function resetMemoryRateLimiterForTests() {
  sharedLimiter = null;
  sharedSensitiveLimiter = null;
  sharedAdminLimiter = null;
  sharedAuthLimiter = null;
}

/**
 * Extracts client IP safely, validating IP syntax and preferring edge-verified
 * headers over client-spoofable values.
 */
function normalizeValidIp(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 45) return null;
  return isIP(trimmed) ? trimmed : null;
}

function getRightmostForwardedIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (!forwarded) return null;
  const parts = forwarded
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return normalizeValidIp(parts[parts.length - 1]);
}

export function getClientIp(request: Request): string {
  if (process.env.VERCEL === "1") {
    const vercelIp = normalizeValidIp(request.headers.get("x-vercel-forwarded-for")?.split(",")[0]);
    if (vercelIp) return vercelIp;

    const forwardedIp = getRightmostForwardedIp(request);
    if (forwardedIp) return forwardedIp;

    const realIp = normalizeValidIp(request.headers.get("x-real-ip") ?? undefined);
    if (realIp) return realIp;
  }

  if (process.env.TRUST_PROXY_HEADERS === "1") {
    const forwardedIp = getRightmostForwardedIp(request);
    if (forwardedIp) return forwardedIp;

    const realIp = normalizeValidIp(request.headers.get("x-real-ip") ?? undefined);
    if (realIp) return realIp;
  }

  return "127.0.0.1";
}
