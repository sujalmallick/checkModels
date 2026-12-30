import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import {
  buildBreadcrumbJsonLd,
  buildItemListJsonLd,
  buildSubpageMetadata,
  buildWebSiteJsonLd,
  SITE_URL,
} from "@/lib/seo";

describe("SEO metadata helpers", () => {
  it("includes locale, canonical, OpenGraph, and Twitter card in buildSubpageMetadata", () => {
    const meta = buildSubpageMetadata({
      title: "Test Page | checkModels",
      description: "Test description.",
      path: "/test",
      type: "article",
    });

    expect(meta.alternates.canonical).toBe("/test");
    expect(meta.openGraph.url).toBe(`${SITE_URL}/test`);
    expect(meta.openGraph.siteName).toBe("checkModels");
    expect(meta.openGraph.locale).toBe("en_US");
    expect(meta.openGraph.type).toBe("article");
    expect(meta.twitter.card).toBe("summary_large_image");
  });

  it("builds valid CollectionPage/ItemList JSON-LD", () => {
    const ld = buildItemListJsonLd({
      name: "OpenAI AI Models",
      description: "Models by OpenAI.",
      path: "/c/openai",
      items: [
        { name: "Model A", path: "/m/model-a" },
        { name: "Model B", path: "/m/model-b" },
      ],
    });

    expect(ld["@context"]).toBe("https://schema.org");
    expect(ld["@type"]).toBe("CollectionPage");
    expect(ld.url).toBe(`${SITE_URL}/c/openai`);
    expect(ld.mainEntity["@type"]).toBe("ItemList");
    expect(ld.mainEntity.numberOfItems).toBe(2);
    expect(ld.mainEntity.itemListElement[0]).toEqual({
      "@type": "ListItem",
      position: 1,
      name: "Model A",
      url: `${SITE_URL}/m/model-a`,
    });
  });

  it("builds valid WebSite and BreadcrumbList JSON-LD", () => {
    const website = buildWebSiteJsonLd();
    expect(website["@type"]).toBe("WebSite");
    expect(website.url).toBe(SITE_URL);

    const crumbs = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Compare", path: "/compare" },
    ]);
    expect(crumbs["@type"]).toBe("BreadcrumbList");
    expect(crumbs.itemListElement).toHaveLength(2);
    expect(crumbs.itemListElement[1]?.item).toBe(`${SITE_URL}/compare`);
  });

  it("returns a valid web app manifest", () => {
    const m = manifest();
    expect(m.name).toBe("checkModels — AI Model Directory");
    expect(m.short_name).toBe("checkModels");
    expect(m.start_url).toBe("/");
    expect(m.display).toBe("standalone");
    expect(m.icons?.map((i) => i.src)).toEqual(["/icon.svg", "/apple-icon"]);
  });
});
