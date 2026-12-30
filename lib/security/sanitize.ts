import { isIP } from "node:net";

/**
 * Strip ASCII control characters (except standard newline/tab), C1 control
 * characters (\u0080-\u009F), and Unicode bidirectional override/isolate
 * characters (\u202A-\u202E, \u2066-\u2069) from untrusted strings.
 */
export function stripControlChars(input: string): string {
  return input.replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0080-\u009F\u202A-\u202E\u2066-\u2069]/g,
    "",
  );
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

function isBlockedIpv4MappedHex(normalized: string): boolean {
  const hexMatch = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(normalized);
  if (!hexMatch) return false;
  const hi = Number.parseInt(hexMatch[1]!, 16);
  const lo = Number.parseInt(hexMatch[2]!, 16);
  const ip = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  return IPV4_PRIVATE_RANGES.some((re) => re.test(ip));
}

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
      /^0+:0+:0+:0+:0+:0+:0+:[01]$/.test(normalized) ||
      /^fe[89ab][0-9a-f]:/.test(normalized) ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("ff") ||
      normalized.startsWith("64:ff9b:") ||
      normalized.startsWith("::ffff:127.") ||
      normalized.startsWith("::ffff:10.") ||
      normalized.startsWith("::ffff:192.168.") ||
      normalized.startsWith("::ffff:169.254.") ||
      normalized.startsWith("::ffff:0.") ||
      /^::ffff:172\.(1[6-9]|2\d|3[0-1])\./.test(normalized) ||
      /^::ffff:100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(normalized) ||
      isBlockedIpv4MappedHex(normalized)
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
    throw new Error("Invalid sourceUrl.");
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
