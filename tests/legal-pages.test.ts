import { describe, expect, it } from "vitest";
import { metadata as privacyMetadata } from "@/app/privacy/page";
import { metadata as termsMetadata } from "@/app/terms/page";
import sitemap from "@/app/sitemap";
import { FOOTER_RESOURCE_LINKS } from "@/lib/navigation";

describe("Legal pages, footer links, and sitemap", () => {
  it("exposes /privacy and /terms metadata with canonical URLs", () => {
    expect(privacyMetadata.alternates?.canonical).toBe("/privacy");
    expect(termsMetadata.alternates?.canonical).toBe("/terms");
  });

  it("links /privacy and /terms in FOOTER_RESOURCE_LINKS", () => {
    const hrefs = FOOTER_RESOURCE_LINKS.map((item) => item.href);
    expect(hrefs).toContain("/privacy");
    expect(hrefs).toContain("/terms");
  });

  it("includes /privacy and /terms in sitemap output", async () => {
    const entries = await sitemap();
    const urls = entries.map((e) => e.url);
    expect(urls.some((u) => u.endsWith("/privacy"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/terms"))).toBe(true);
  });
});
