import { describe, expect, it } from "vitest";
import {
  buildRssXml,
  createPriceChangeChangelogEntry,
  getStaticChangelogItems,
} from "@/lib/changelog";

describe("Phase 5 changelog & RSS", () => {
  it("automatically creates a price changelog entry when price changes", () => {
    const entry = createPriceChangeChangelogEntry({
      modelSlug: "claude-sonnet-4",
      modelName: "Claude Sonnet 4",
      companyName: "Anthropic",
      prevInput: 3,
      prevOutput: 15,
      nextInput: 2.5,
      nextOutput: 12,
      happenedAt: "2026-12-11T00:00:00Z",
    });

    expect(entry).not.toBeNull();
    expect(entry?.kind).toBe("price");
    expect(entry?.summary).toContain("$3 / $15 → $2.50 / $12");
    expect(entry?.priceChangePct).toBe(-19);
  });

  it("includes price-drop and deprecation badges in RSS XML", () => {
    const xml = buildRssXml([
      {
        id: "drop-1",
        modelSlug: "gemini-4-neon",
        modelName: "Gemini 4 Neon",
        companyName: "Google",
        kind: "price",
        summary: "Price halved.",
        happenedAt: "2026-12-12T00:00:00Z",
        priceChangePct: -50,
      },
      {
        id: "dep-1",
        modelSlug: "legacy-1",
        modelName: "Legacy 1",
        companyName: "OpenAI",
        kind: "deprecation",
        summary: "Sunset scheduled.",
        happenedAt: "2026-12-13T00:00:00Z",
        deprecationDate: "2027-02-01",
      },
    ]);
    expect(xml).toContain("[-50%]");
    expect(xml).toContain("[Deprecating 2027-02-01]");
  });

  it("returns null when prices are unchanged", () => {
    const entry = createPriceChangeChangelogEntry({
      modelSlug: "claude-sonnet-4",
      modelName: "Claude Sonnet 4",
      companyName: "Anthropic",
      prevInput: 3,
      prevOutput: 15,
      nextInput: 3,
      nextOutput: 15,
      happenedAt: "2026-12-11T00:00:00Z",
    });
    expect(entry).toBeNull();
  });

  it("renders valid RSS 2.0 XML with escaped entities and model links", () => {
    const items = getStaticChangelogItems();
    expect(items.length).toBe(16);

    const xml = buildRssXml([
      {
        id: "price-test",
        modelSlug: "gpt-4-1",
        modelName: "GPT-4.1",
        companyName: "OpenAI & Partners",
        kind: "price",
        summary: "Price updated: $2 < $3",
        happenedAt: "2026-12-11T00:00:00Z",
      },
    ]);

    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">');
    expect(xml).toContain('rel="self" type="application/rss+xml"');
    expect(xml).toContain("<language>en</language>");
    expect(xml).toContain("<lastBuildDate>Fri, 11 Dec 2026 00:00:00 GMT</lastBuildDate>");
    expect(xml).toContain("OpenAI &amp; Partners");
    expect(xml).toContain("$2 &lt; $3");
    expect(xml).toContain("/m/gpt-4-1</link>");
  });
});
