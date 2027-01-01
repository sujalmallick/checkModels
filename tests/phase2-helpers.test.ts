import { describe, expect, it } from "vitest";
import {
  computeBlendedPrice,
  computeIntelligencePerDollar,
  formatPrice,
  formatTokens,
  outputPriceLogRatio,
} from "@/lib/pricing";
import { parseQuery } from "@/lib/query";
import { MiniSearchProvider } from "@/lib/search";

describe("pricing helpers", () => {
  it("computes 3:1 blended price accurately and preserves null", () => {
    // From PDF Phase 2 addendum acceptance criteria: input 4 and output 20 -> blended 8
    expect(computeBlendedPrice(4, 20)).toBe(8);
    expect(computeBlendedPrice(3, 15)).toBe(6);
    expect(computeBlendedPrice(null, 20)).toBeNull();
    expect(computeBlendedPrice(4, null)).toBeNull();
  });

  it("computes intelligence per dollar and handles missing/zero inputs", () => {
    expect(computeIntelligencePerDollar(80, 8)).toBe(10);
    expect(computeIntelligencePerDollar(null, 8)).toBeNull();
    expect(computeIntelligencePerDollar(80, 0)).toBeNull();
  });

  it("formats prices, tokens, and log-scale ratios", () => {
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice(0)).toBe("$0");
    expect(formatPrice(0.15)).toBe("$0.15");
    expect(formatPrice(0.3)).toBe("$0.30");
    expect(formatPrice(0.125)).toBe("$0.125");
    expect(formatPrice(0.035)).toBe("$0.035");
    expect(formatPrice(0.02)).toBe("$0.02");
    expect(formatPrice(0.032878)).toBe("$0.0329");
    expect(formatPrice(0.00001)).toBe("<$0.0001");
    expect(formatPrice(0.9999)).toBe("$1.00");
    expect(formatPrice(1.5)).toBe("$1.50");
    expect(formatPrice(15)).toBe("$15.00");
    expect(computeBlendedPrice(0, 0)).toBeNull();
    expect(computeBlendedPrice(3, 15)).toBe(6);
    expect(formatTokens(null)).toBe("—");
    expect(formatTokens(1_000_000)).toBe("1M");
    expect(formatTokens(200_000)).toBe("200K");
    expect(outputPriceLogRatio(null)).toBe(0);
    expect(outputPriceLogRatio(0.1)).toBeCloseTo(0, 5);
    expect(outputPriceLogRatio(100)).toBeCloseTo(1, 5);
  });
});

describe("parseQuery", () => {
  it("parses plain-language filters like 'open weights under $4'", () => {
    const parsed = parseQuery("open weights under $4");
    expect(parsed.openWeights).toBe(true);
    expect(parsed.maxOutputPrice).toBe(4);
    expect(parsed.textTerms).toBe("");
    expect(parsed.activeDescriptions).toEqual(["Open weights", "Blended <= $4/1M"]);
  });

  it("falls back unrecognized words to textTerms", () => {
    const parsed = parseQuery("open weight coding 200k");
    expect(parsed.openWeights).toBe(true);
    expect(parsed.minContextTokens).toBe(200_000);
    expect(parsed.textTerms).toBe("coding");
  });
});

describe("MiniSearchProvider", () => {
  it("finds models by name, company, and bestFor", () => {
    const provider = new MiniSearchProvider([
      {
        slug: "claude-sonnet-4",
        name: "Claude Sonnet 4",
        apiId: "claude-sonnet-4-20250514",
        companyName: "Anthropic",
        companySlug: "anthropic",
        bestFor: "Coding agents and tool use",
        family: "Claude 4",
      },
      {
        slug: "deepseek-r1",
        name: "DeepSeek R1",
        apiId: "deepseek-reasoner",
        companyName: "DeepSeek",
        companySlug: "deepseek",
        bestFor: "Open-weights reasoning",
        family: "R1",
      },
    ]);

    expect(provider.search("sonnet")[0]?.slug).toBe("claude-sonnet-4");
    expect(provider.search("deepseek")[0]?.slug).toBe("deepseek-r1");
    expect(provider.search("")).toEqual([]);
  });
});
