import { describe, expect, it } from "vitest";
import {
  buildRssXml,
  createPriceChangeChangelogEntry,
  extractDeprecationDateFromSummary,
  formatReleaseChangelogSummary,
  getStaticChangelogItems,
  isNoOpPriceSummary,
  isPlausibleDeprecationDate,
  sanitizeChangelogItems,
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
    expect(entry?.summary).toContain("$3.00 / $15.00 → $2.50 / $12.00");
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

  it("suppresses no-ops, collapses same-day flip-flops, flags >200% swings, relabels old models, and extracts real sunset dates", () => {
    expect(
      isNoOpPriceSummary(
        "Auto-updated pricing for DeepSeek V4.1 Flash: $0.05 / $0.24 → $0.05 / $0.24 (OpenRouter)",
      ),
    ).toBe(true);

    expect(
      extractDeprecationDateFromSummary(
        "OpenRouter scheduled deprecation for GPT-4o (2024-05-13) on 2027-01-13",
        null,
        "2024-05-13",
      ),
    ).toBe("2027-01-13");
    expect(isPlausibleDeprecationDate("2024-05-13", "2024-05-13")).toBe(false);
    expect(isPlausibleDeprecationDate("2027-01-13", "2024-05-13")).toBe(true);

    expect(
      formatReleaseChangelogSummary(
        "GPT-4o (2024-05-13)",
        "2024-05-13",
        new Date("2026-12-31T00:00:00Z"),
        "OpenRouter",
      ),
    ).toBe("Added to directory: GPT-4o (2024-05-13) (released 2024-05-13, OpenRouter)");

    const releaseDates = new Map<string, string | null>([
      ["gpt-4o", "2024-05-13"],
      ["deepseek-flash", "2026-12-01"],
      ["minimax-m3", "2026-12-01"],
      ["spike-model", "2026-12-01"],
    ]);

    const cleaned = sanitizeChangelogItems(
      [
        {
          id: "db-1",
          modelSlug: "deepseek-flash",
          modelName: "DeepSeek Flash",
          companyName: "DeepSeek",
          kind: "price",
          summary:
            "Auto-updated pricing for DeepSeek Flash: $0.05 / $0.24 → $0.05 / $0.24 (OpenRouter)",
          happenedAt: "2026-12-31",
        },
        {
          id: "db-2",
          modelSlug: "minimax-m3",
          modelName: "MiniMax M3",
          companyName: "MiniMax",
          kind: "price",
          summary: "Auto-updated pricing for MiniMax M3: $0.15 / $0.6 → $0.075 / $0.3 (OpenRouter)",
          happenedAt: "2027-01-01",
        },
        {
          id: "db-3",
          modelSlug: "minimax-m3",
          modelName: "MiniMax M3",
          companyName: "MiniMax",
          kind: "price",
          summary: "Auto-updated pricing for MiniMax M3: $0.075 / $0.3 → $0.15 / $0.6 (OpenRouter)",
          happenedAt: "2027-01-01",
        },
        {
          id: "db-4",
          modelSlug: "spike-model",
          modelName: "Spike Model",
          companyName: "Lab",
          kind: "price",
          summary: "Updated pricing for Spike Model: $0.10 / $0.20 → $0.50 / $1.00 (OpenRouter)",
          happenedAt: "2027-01-01",
        },
        {
          id: "db-5",
          modelSlug: "gpt-4o",
          modelName: "GPT-4o (2024-05-13)",
          companyName: "OpenAI",
          kind: "release",
          summary: "Auto-published new model GPT-4o (2024-05-13) (OpenRouter)",
          happenedAt: "2026-12-31",
        },
        {
          id: "db-6",
          modelSlug: "gpt-4o",
          modelName: "GPT-4o (2024-05-13)",
          companyName: "OpenAI",
          kind: "deprecation",
          summary: "OpenRouter scheduled deprecation for GPT-4o (2024-05-13) on 2027-01-13",
          happenedAt: "2026-12-31",
          deprecationDate: "2024-05-13",
        },
      ],
      releaseDates,
    );

    expect(cleaned.some((i) => i.modelSlug === "deepseek-flash")).toBe(false);
    expect(cleaned.some((i) => i.modelSlug === "minimax-m3")).toBe(false);

    const spike = cleaned.find((i) => i.modelSlug === "spike-model");
    expect(spike?.priceChangePct).toBe(400);
    expect(spike?.unverified).toBe(true);
    expect(spike?.summary).toContain("(OpenRouter)");

    const rel = cleaned.find((i) => i.id === "db-5");
    expect(rel?.summary).toContain("Added to directory:");

    const dep = cleaned.find((i) => i.id === "db-6");
    expect(dep?.deprecationDate).toBe("2027-01-13");

    const approvedOld = sanitizeChangelogItems(
      [
        {
          id: "db-7",
          modelSlug: "gpt-4o",
          modelName: "GPT-4o (2024-05-13)",
          companyName: "OpenAI",
          kind: "release",
          summary: "Approved GPT-4o (2024-05-13) (OpenRouter)",
          happenedAt: "2026-12-24",
        },
      ],
      releaseDates,
    );
    expect(approvedOld[0]?.summary).toBe(
      "Added to directory: GPT-4o (2024-05-13) (released 2024-05-13, OpenRouter)",
    );
  });
});
