const SECRET_KEY_PATTERN = /(secret|token|password|authorization|cookie|dsn|database_url|key)/i;

export function scrubObject(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value
      .replace(/(bearer\s+)[a-z0-9._~+/=:-]+/gi, "$1[REDACTED]")
      .replace(/((?:postgres(?:ql)?|rediss?):\/\/[^:\s/]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2")
      .replace(
        /\b(gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
        "[REDACTED_GH_TOKEN]",
      );
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubObject(value.message, seen),
    };
  }
  if (typeof value === "object") {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    if (Array.isArray(value)) {
      return value.map((item) => scrubObject(item, seen));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = scrubObject(v, seen);
      }
    }
    return out;
  }
  return value;
}

const spikeBuckets = new Map<string, { count: number; resetAt: number }>();

export function trackSecuritySpike(
  kind: "auth_401" | "auth_403" | "csrf_403" | "rate_limit_429",
  threshold = 20,
): boolean {
  const now = Date.now();
  const bucket = spikeBuckets.get(kind);
  if (!bucket || now >= bucket.resetAt) {
    spikeBuckets.set(kind, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  bucket.count += 1;
  if (bucket.count === threshold) {
    logWarn("security_spike_detected", { kind, countInMinute: bucket.count });
    return true;
  }
  return false;
}

export function logInfo(event: string, meta?: Record<string, unknown>) {
  console.info(
    JSON.stringify({
      level: "info",
      event,
      ts: new Date().toISOString(),
      ...(meta ? (scrubObject(meta) as Record<string, unknown>) : {}),
    }),
  );
}

export function logWarn(event: string, meta?: Record<string, unknown>) {
  console.warn(
    JSON.stringify({
      level: "warn",
      event,
      ts: new Date().toISOString(),
      ...(meta ? (scrubObject(meta) as Record<string, unknown>) : {}),
    }),
  );
}

export function logError(event: string, meta?: Record<string, unknown>) {
  console.error(
    JSON.stringify({
      level: "error",
      event,
      ts: new Date().toISOString(),
      ...(meta ? (scrubObject(meta) as Record<string, unknown>) : {}),
    }),
  );
}
