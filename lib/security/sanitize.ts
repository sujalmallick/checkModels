import { isIP } from "node:net";

/**
 * Strip ASCII control characters (except standard newline/tab) from untrusted strings.
 */
export function stripControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

/**
 * Safely serialize JSON-LD for <script type="application/ld+json"> by escaping
 * `<`, `>`, and `&` so an embedded `</script>` can never break out of the tag.
 */
export function safeJsonLdStringify(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
}

export const INGESTION_ALLOWED_HOSTS = new Set<string>(["openrouter.ai"]);

const IPV4_PRIVATE_RANGES = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./,
];

export function isBlockedIp(ip: string): boolean {
  const normalized = ip
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  const kind = isIP(normalized);
  if (kind === 4) {
    return IPV4_PRIVATE_RANGES.some((re) => re.test(normalized));
  }
  if (kind === 6) {
    return (
      normalized === "::1" ||
      normalized === "::" ||
      normalized.startsWith("fe80:") ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("::ffff:127.") ||
      normalized.startsWith("::ffff:10.") ||
      normalized.startsWith("::ffff:192.168.") ||
      normalized.startsWith("::ffff:169.254.")
    );
  }
  return false;
}

export function validateIngestionUrl(
  rawUrl: string,
  allowedHosts: ReadonlySet<string> = INGESTION_ALLOWED_HOSTS,
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== "https:") {
    throw new Error(`Blocked non-HTTPS protocol: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new Error("Blocked URL containing embedded credentials.");
  }

  if (parsed.port && parsed.port !== "443") {
    throw new Error(`Blocked non-default HTTPS port: ${parsed.port}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (isBlockedIp(host) || host === "localhost" || host.endsWith(".local")) {
    throw new Error(`Blocked private/loopback host: ${host}`);
  }

  if (!allowedHosts.has(host)) {
    throw new Error(`Host not in ingestion allowlist: ${host}`);
  }

  return parsed;
}
