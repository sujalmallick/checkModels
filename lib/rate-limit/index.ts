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
const DEFAULT_WINDOW_MS = 60_000;

export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit = DEFAULT_LIMIT,
    private readonly windowMs = DEFAULT_WINDOW_MS,
  ) {}

  async check(key: string): Promise<RateLimitResult> {
    const now = Date.now();
    const existing = this.buckets.get(key);

    if (!existing || now >= existing.resetAt) {
      const resetAt = now + this.windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        limit: this.limit,
        remaining: Math.max(this.limit - 1, 0),
        resetSeconds: Math.ceil(this.windowMs / 1000),
      };
    }

    existing.count += 1;
    const allowed = existing.count <= this.limit;
    const remaining = Math.max(this.limit - existing.count, 0);
    const resetSeconds = Math.max(Math.ceil((existing.resetAt - now) / 1000), 1);

    return { allowed, limit: this.limit, remaining, resetSeconds };
  }
}

export class UpstashRateLimiter implements RateLimiter {
  constructor(
    private readonly restUrl: string,
    private readonly restToken: string,
    private readonly limit = DEFAULT_LIMIT,
    private readonly windowSeconds = 60,
  ) {}

  async check(key: string): Promise<RateLimitResult> {
    const bucketKey = `ratelimit:${key}:${Math.floor(Date.now() / (this.windowSeconds * 1000))}`;
    const res = await fetch(`${this.restUrl}/pipeline`, {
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
    });

    if (!res.ok) {
      throw new Error(`Upstash rate limit request failed with ${res.status}`);
    }

    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data[0]?.result ?? 1);
    return {
      allowed: count <= this.limit,
      limit: this.limit,
      remaining: Math.max(this.limit - count, 0),
      resetSeconds: this.windowSeconds,
    };
  }
}

let sharedLimiter: RateLimiter | null = null;

export function getPublicApiRateLimiter(): RateLimiter {
  if (sharedLimiter) return sharedLimiter;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token && !url.includes("replace-with")) {
    sharedLimiter = new UpstashRateLimiter(url, token);
  } else {
    if (process.env.NODE_ENV === "production") {
      logError("upstash_rate_limiter_missing_in_production", {
        message:
          "CRITICAL: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is missing in production; falling back to per-instance memory limiter.",
      });
    }
    sharedLimiter = new MemoryRateLimiter();
  }
  return sharedLimiter;
}

export function resetMemoryRateLimiterForTests() {
  sharedLimiter = null;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}
