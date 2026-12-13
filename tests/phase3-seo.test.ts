import { describe, expect, it } from "vitest";
import { COMPANIES, MODELS } from "@/lib/data/models";
import {
  USE_CASE_PAGES,
  buildBreadcrumbJsonLd,
  buildCompanySeoMetadata,
  buildModelJsonLd,
  buildModelSeoMetadata,
  buildWebSiteJsonLd,
} from "@/lib/seo";

describe("Phase 3 SEO & structured data", () => {
  it("generates unique title and description for every model", () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();

    for (const model of MODELS) {
      const { title, description } = buildModelSeoMetadata(model);
      expect(title.length).toBeGreaterThan(15);
      expect(description.length).toBeGreaterThan(25);
      expect(titles.has(title)).toBe(false);
      expect(descriptions.has(description)).toBe(false);
      titles.add(title);
      descriptions.add(description);
    }
  });

  it("generates unique title and description for every company", () => {
    const titles = new Set<string>();
    for (const company of COMPANIES) {
      const count = MODELS.filter((m) => m.companySlug === company.slug).length;
      const { title, description } = buildCompanySeoMetadata(company, count);
      expect(title).toContain(company.name);
      expect(description.length).toBeGreaterThan(20);
      expect(titles.has(title)).toBe(false);
      titles.add(title);
    }
  });

  it("produces valid JSON-LD structured data and omits offers when price is null", () => {
    const priced = MODELS.find((m) => m.inputPerMtok !== null && m.outputPerMtok !== null);
    const unpriced = MODELS.find((m) => m.inputPerMtok === null);

    expect(priced).toBeDefined();
    expect(unpriced).toBeDefined();

    if (priced) {
      const ld = buildModelJsonLd(priced);
      expect(ld["@context"]).toBe("https://schema.org");
      expect(ld["@type"]).toBe("SoftwareApplication");
      expect(ld.offers).toBeDefined();
    }

    if (unpriced) {
      const ld = buildModelJsonLd(unpriced);
      expect(ld.offers).toBeUndefined();
    }
  });

  it("matches at least one model for every use-case page", () => {
    for (const page of USE_CASE_PAGES) {
      const matches = MODELS.filter(page.filter);
      expect(matches.length).toBeGreaterThan(0);
    }
  });

  it("builds valid WebSite and BreadcrumbList JSON-LD", () => {
    const site = buildWebSiteJsonLd();
    expect(site["@type"]).toBe("WebSite");
    const crumbs = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Benchmarks", path: "/benchmarks" },
    ]);
    expect(crumbs["@type"]).toBe("BreadcrumbList");
    expect(crumbs.itemListElement).toHaveLength(2);
  });
});
