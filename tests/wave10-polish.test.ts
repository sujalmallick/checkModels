import { describe, expect, it } from "vitest";
import { createNeonPool, isNeonHostname } from "@/lib/db";
import { scrubObject } from "@/lib/logging";
import { isBlockedIp, validateIngestionUrl } from "@/lib/security/sanitize";

describe("Wave 10: SSRF IPv6 hex, log scrubbing, Neon hostname check", () => {
  it("blocks IPv4-mapped IPv6 hex/normalized forms and reserved IPv6 ranges", () => {
    expect(isBlockedIp("::ffff:7f00:1")).toBe(true); // 127.0.0.1
    expect(isBlockedIp("[::ffff:a00:1]")).toBe(true); // 10.0.0.1
    expect(isBlockedIp("::ffff:c0a8:1")).toBe(true); // 192.168.0.1
    expect(isBlockedIp("::ffff:ac10:1")).toBe(true); // 172.16.0.1
    expect(isBlockedIp("::ffff:a9fe:a9fe")).toBe(true); // 169.254.169.254
    expect(isBlockedIp("0:0:0:0:0:0:0:1")).toBe(true);
    expect(isBlockedIp("febf::1")).toBe(true);
    expect(isBlockedIp("ff02::1")).toBe(true);
    expect(isBlockedIp("64:ff9b::1")).toBe(true);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("::ffff:808:808")).toBe(false); // 8.8.8.8
  });

  it("validateIngestionUrl does not echo raw attacker URL on invalid input", () => {
    const junk = "not-a-url-with-secret-payload";
    expect(() => validateIngestionUrl(junk)).toThrow("Invalid sourceUrl.");
  });

  it("scrubObject redacts github_pat_, redis:// passwords, bearer specials, and Error instances", () => {
    const pat = `${"github_"}${"pat_"}${"a".repeat(24)}`;
    const bearer = `Bearer ${"tok+1/2=3:4~5"}`;
    const scrubbed = scrubObject({
      note: `token ${pat} and ${bearer} and rediss://default:superpass@upstash.io:6379`,
      err: new Error(`connect postgresql://u:pw@db.local/app failed`),
    }) as { note: string; err: { name: string; message: string } };

    expect(scrubbed.note).not.toContain(pat);
    expect(scrubbed.note).toContain("[REDACTED_GH_TOKEN]");
    expect(scrubbed.note).not.toContain("tok+1/2=3:4~5");
    expect(scrubbed.note).not.toContain("superpass");
    expect(scrubbed.err.name).toBe("Error");
    expect(scrubbed.err.message).not.toContain("pw");
  });

  it("isNeonHostname checks parsed hostname instead of substring", () => {
    expect(isNeonHostname("postgresql://u:p@ep-cool.us-east-2.aws.neon.tech/neondb")).toBe(true);
    expect(isNeonHostname("postgresql://u:p@evil.example/db?ref=foo.neon.tech")).toBe(false);
    expect(isNeonHostname("postgresql://u:p@localhost:5432/checkmodels")).toBe(false);
    expect(isNeonHostname("not-a-url")).toBe(false);
  });

  it("createNeonPool omits PgBouncer-incompatible startup options and attaches an error listener", async () => {
    const pool = createNeonPool(
      "postgresql://user:pass@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require",
      { max: 3 },
    );
    expect((pool.options as { options?: string }).options).toBeUndefined();
    expect(pool.options.max).toBe(3);
    expect(pool.listenerCount("error")).toBeGreaterThanOrEqual(1);
    await pool.end();
  });
});
