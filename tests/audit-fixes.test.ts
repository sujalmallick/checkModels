import { describe, expect, it } from "vitest";
import { formatCompareMarkdown } from "@/lib/compare-matrix";
import { formatCompactTokens } from "@/lib/calculator";
import { MODELS } from "@/lib/data/models";
import type { ModelItem } from "@/lib/data/types";
import { groupDuplicateModels, pickCanonicalDuplicate } from "@/lib/merge-duplicates";
import {
  companyNameKey,
  mergedStatusFor,
  mergedTargetSlug,
  normalizeModelName,
  stripVendorApiId,
} from "@/lib/model-identity";
import { stripMarkdownLinks } from "@/lib/model-display";
import { computeBlendedPrice, formatTokenPricePair, hasPublishedTokenPrice } from "@/lib/pricing";
import { USE_CASE_PAGES } from "@/lib/seo";
import { filterAndSortModels } from "@/lib/query/filter-models";
import { recommendModels } from "@/lib/use-picker";

function makeModel(overrides: Partial<ModelItem> & { slug: string; name: string }): ModelItem {
  return {
    ...MODELS[0]!,
    scores: [],
    intelligenceIndex: null,
    speedTokensPerSec: null,
    ttftSeconds: null,
    ...overrides,
  };
}

describe("C1 unpublished $0/$0 token prices", () => {
  it("treats a zero/zero pair as unpublished and keeps real free-looking partial prices", () => {
    expect(hasPublishedTokenPrice(0, 0)).toBe(false);
    expect(hasPublishedTokenPrice(0, 1)).toBe(true);
    expect(computeBlendedPrice(0, 0)).toBeNull();
    expect(formatTokenPricePair(0, 0)).toBe("— / —");
  });

  it("keeps $0/$0 models out of cheapest sort, price filters, and cheapest-high-volume", () => {
    const free = makeModel({
      slug: "lyria-4",
      name: "Lyria 4",
      inputPerMtok: 0,
      outputPerMtok: 0,
    });
    const cheap = makeModel({
      slug: "mistral-nemo",
      name: "Mistral Nemo",
      inputPerMtok: 0.03,
      outputPerMtok: 0.03,
    });
    const sorted = filterAndSortModels([free, cheap], { sort: "cheapest" });
    expect(sorted.map((m) => m.slug)).toEqual(["mistral-nemo", "lyria-4"]);
    expect(filterAndSortModels([free, cheap], { maxOutputPrice: 4 }).map((m) => m.slug)).toEqual([
      "mistral-nemo",
    ]);

    const cheapestPage = USE_CASE_PAGES.find((p) => p.slug === "cheapest-high-volume")!;
    expect(cheapestPage.filter(free)).toBe(false);
    expect(cheapestPage.filter(cheap)).toBe(true);

    const picks = recommendModels([free, cheap], {
      task: "cheap-bulk",
      privacy: "any",
      budget: "any",
    });
    expect(picks[0]?.slug).toBe("mistral-nemo");
  });
});

describe("H1 identity matching and duplicate grouping", () => {
  it("strips vendor prefixes and normalizes display names while preserving + variants", () => {
    expect(stripVendorApiId("deepseek/deepseek-chat")).toBe("deepseek-chat");
    expect(stripVendorApiId("deepseek-chat")).toBe("deepseek-chat");
    expect(stripVendorApiId("amazon.ergo-1.0", "amazon")).toBe("ergo-1.0");
    expect(stripVendorApiId("amazon/ergo-1.0", "amazon")).toBe("ergo-1.0");
    expect(stripVendorApiId("gpt-4.1", "openai")).toBe("gpt-4.1");
    expect(normalizeModelName("Mistral: Mistral Large 4", "Mistral")).toBe("mistral large 4");
    expect(normalizeModelName("Command R+ (08-2024)", "Cohere")).toBe("command r plus");
    expect(normalizeModelName("Command R (08-2024)", "Cohere")).toBe("command r");
    expect(companyNameKey("cohere", "Command A+", "Cohere")).not.toBe(
      companyNameKey("cohere", "Command A", "Cohere"),
    );
    expect(companyNameKey("mistral", "Mistral Large 4", "Mistral")).toBe(
      "mistral::mistral large 4",
    );
  });

  it("groups seed and OpenRouter rows and prefers the more complete OpenRouter listing", () => {
    const groups = groupDuplicateModels([
      {
        id: 1,
        slug: "deepseek-v3",
        name: "DeepSeek V3",
        apiId: "deepseek-chat",
        companySlug: "deepseek",
        companyName: "DeepSeek",
        status: "active",
        contextTokens: 128000,
        maxOutputTokens: 8192,
        cachedInputPerMtok: 0.07,
        inputPerMtok: 0.27,
        outputPerMtok: 1.1,
      },
      {
        id: 2,
        slug: "deepseek-chat",
        name: "DeepSeek V3",
        apiId: "deepseek/deepseek-chat",
        companySlug: "deepseek",
        companyName: "DeepSeek",
        status: "active",
        contextTokens: 163840,
        maxOutputTokens: 16000,
        cachedInputPerMtok: null,
        inputPerMtok: 0.2574,
        outputPerMtok: 1.0287,
      },
      {
        id: 3,
        slug: "already-merged",
        name: "DeepSeek V3",
        apiId: "old",
        companySlug: "deepseek",
        companyName: "DeepSeek",
        status: mergedStatusFor("deepseek-chat"),
        contextTokens: null,
        maxOutputTokens: null,
        cachedInputPerMtok: null,
        inputPerMtok: null,
        outputPerMtok: null,
      },
    ]);
    expect(groups).toHaveLength(1);
    expect(pickCanonicalDuplicate(groups[0]!).slug).toBe("deepseek-chat");
    expect(mergedTargetSlug(mergedStatusFor("deepseek-chat"))).toBe("deepseek-chat");
  });
});

describe("H2 markdown omits empty intelligence rows", () => {
  it("does not emit Intelligence Index when no compared model has a score", () => {
    const md = formatCompareMarkdown([
      makeModel({ slug: "a", name: "A", intelligenceIndex: null }),
      makeModel({ slug: "b", name: "B", intelligenceIndex: null }),
    ]);
    expect(md).not.toContain("Intelligence Index");
    expect(md).not.toContain("| Speed |");
    expect(md).not.toContain("| TTFT |");
  });
});

describe("M3 and L3 formatting helpers", () => {
  it("strips markdown links from descriptions", () => {
    expect(
      stripMarkdownLinks(
        "It maintains the intelligence level of [GPT-4 Turbo](/models/openai/gpt-4-turbo).",
      ),
    ).toBe("It maintains the intelligence level of GPT-4 Turbo.");
  });

  it("formats token totals in trillions", () => {
    expect(formatCompactTokens(4_500_000_000_000)).toBe("4.5T");
    expect(formatCompactTokens(4_500_000_000)).toBe("4.5B");
  });
});
