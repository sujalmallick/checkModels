import { describe, expect, it } from "vitest";
import { MODELS, USE_PICKER_PRESETS } from "@/lib/data/models";
import type { ModelItem } from "@/lib/data/types";
import { formatCompareMarkdown, summarizeModelDelta } from "@/lib/compare-matrix";
import { findDropInAlternatives } from "@/lib/migration";
import { formatPrice, formatTokens, outputPriceLogRatio } from "@/lib/pricing";
import { filterAndSortModels } from "@/lib/query/filter-models";
import { MiniSearchProvider } from "@/lib/search";
import { USE_CASE_PAGES } from "@/lib/seo";
import { explainModelPick, recommendModels } from "@/lib/use-picker";

function makeModel(overrides: Partial<ModelItem> & { slug: string; name: string }): ModelItem {
  return {
    ...MODELS[0]!,
    scores: [],
    ...overrides,
  };
}

describe("Wave 3: logic edge cases & consistency", () => {
  it("MiniSearchProvider requires AND matches first and falls back to OR only when empty", () => {
    const provider = new MiniSearchProvider([
      {
        slug: "claude-sonnet",
        name: "Claude Sonnet",
        apiId: "claude-sonnet",
        companyName: "Anthropic",
        companySlug: "anthropic",
        bestFor: "Coding agents",
        family: "Claude",
      },
      {
        slug: "deepseek-r1",
        name: "DeepSeek R1",
        apiId: "deepseek-reasoner",
        companyName: "DeepSeek",
        companySlug: "deepseek",
        bestFor: "Math reasoning",
        family: "R1",
      },
    ]);

    const both = provider.search("claude coding");
    expect(both.map((h) => h.slug)).toEqual(["claude-sonnet"]);

    const fallback = provider.search("claude r1");
    expect(fallback.map((h) => h.slug)).toEqual(
      expect.arrayContaining(["claude-sonnet", "deepseek-r1"]),
    );
  });

  it("handles NaN, Infinity, negative values, and 999_999 rounding in pricing helpers", () => {
    expect(formatPrice(Number.NaN)).toBe("—");
    expect(formatPrice(Number.POSITIVE_INFINITY)).toBe("—");
    expect(formatPrice(-1)).toBe("—");

    expect(formatTokens(Number.NaN)).toBe("—");
    expect(formatTokens(-100)).toBe("—");
    expect(formatTokens(999_999)).toBe("1M");
    expect(formatTokens(1_000_000)).toBe("1M");
    expect(formatTokens(1_250_000)).toBe("1.3M");

    expect(outputPriceLogRatio(Number.NaN)).toBe(0);
    expect(outputPriceLogRatio(Number.POSITIVE_INFINITY)).toBe(0);
    expect(outputPriceLogRatio(10, 100, 10)).toBe(0);
    expect(outputPriceLogRatio(10, 0, 100)).toBe(0);
  });

  it("escapes backticks/HTML in Markdown, guards non-finite metrics, and handles $0 baseline delta", () => {
    const freeBase = makeModel({
      slug: "free",
      name: "Free <script>",
      apiId: "weird`id",
      inputPerMtok: 0,
      outputPerMtok: 0,
      intelligenceIndex: Number.NaN,
      speedTokensPerSec: Number.POSITIVE_INFINITY,
      ttftSeconds: Number.NaN,
    });
    const paid = makeModel({
      slug: "paid",
      name: "Paid",
      inputPerMtok: 2,
      outputPerMtok: 6,
    });

    expect(summarizeModelDelta(freeBase, paid)).not.toContain("Paid ($3/1M)");
    expect(summarizeModelDelta(freeBase, paid)).not.toContain("Free");

    const md = formatCompareMarkdown([freeBase]);
    expect(md).toContain("Free &lt;script&gt;");
    expect(md).toContain("``weird`id``");
    expect(md).toContain("| Input / Output (1M) | — / — |");
    expect(md).not.toContain("| Intelligence Index |");
    expect(md).not.toContain("| Speed |");
    expect(md).not.toContain("| TTFT |");
  });

  it("recommendModels keeps only active models and explainModelPick guards non-finite values", () => {
    const active = makeModel({
      slug: "active-m",
      name: "Active Model",
      status: "active",
      inputPerMtok: 0.5,
      outputPerMtok: 1.5,
      intelligenceIndex: Number.NaN,
      speedTokensPerSec: Number.POSITIVE_INFINITY,
      contextTokens: 200_000,
    });
    const preview = makeModel({
      slug: "preview-m",
      name: "Preview Model",
      status: "preview",
      outputPerMtok: 0.2,
    });
    const deprecated = makeModel({
      slug: "old-m",
      name: "Deprecated Model",
      status: "deprecated",
      outputPerMtok: 0.1,
    });

    const picks = recommendModels([preview, deprecated, active], {
      task: "cheap-bulk",
      privacy: "any",
      budget: "under-5",
    });
    expect(picks.map((m) => m.slug)).toEqual(["active-m"]);

    const reason = explainModelPick(active, {
      task: "cheap-bulk",
      privacy: "any",
      budget: "under-5",
    });
    expect(reason).not.toContain("NaN");
    expect(reason).not.toContain("Infinity");
    expect(reason).toContain("$0.50 / $1.50 per 1M");
  });

  it("filterAndSortModels and findDropInAlternatives sort nullable/non-finite fields stably", () => {
    const a = makeModel({
      slug: "a",
      name: "Model A",
      inputPerMtok: null,
      outputPerMtok: null,
      contextTokens: null,
      speedTokensPerSec: null,
      intelligenceIndex: null,
      releasedAt: "2026-01-01",
    });
    const b = makeModel({
      slug: "b",
      name: "Model B",
      inputPerMtok: 1,
      outputPerMtok: 3,
      contextTokens: 200_000,
      speedTokensPerSec: 80,
      intelligenceIndex: 55,
      releasedAt: "2026-02-01",
    });
    const c = makeModel({
      slug: "c",
      name: "Model C",
      inputPerMtok: null,
      outputPerMtok: null,
      contextTokens: null,
      speedTokensPerSec: null,
      intelligenceIndex: Number.NaN,
      releasedAt: "2026-01-15",
    });

    expect(filterAndSortModels([a, b, c], { sort: "cheapest" }).map((m) => m.slug)[0]).toBe("b");
    expect(filterAndSortModels([a, b, c], { sort: "fastest" }).map((m) => m.slug)[0]).toBe("b");
    expect(filterAndSortModels([a, b, c], { sort: "context" }).map((m) => m.slug)[0]).toBe("b");

    const source = makeModel({
      slug: "src",
      name: "Source",
      inputPerMtok: 4,
      outputPerMtok: 12,
      contextTokens: 128_000,
    });
    const alts = findDropInAlternatives(source, [a, c, b], 3);
    expect(alts.map((x) => x.model.slug)).toEqual(["b"]);
  });

  it("aligns USE_PICKER_PRESETS and USE_CASE_PAGES thresholds (1M+ context and $2.50/1M output)", () => {
    const cheapPreset = USE_PICKER_PRESETS.find((p) => p.id === "cheap-volume");
    const cheapPage = USE_CASE_PAGES.find((p) => p.slug === "cheapest-high-volume");
    expect(cheapPreset?.query).toBe("under $2.5");
    expect(cheapPage?.summary).toContain("$2.50");

    const longPreset = USE_PICKER_PRESETS.find((p) => p.id === "long-context");
    const longPage = USE_CASE_PAGES.find((p) => p.slug === "long-context");
    expect(longPreset?.label).toContain("1M+");
    expect(longPage?.title).toContain("1M+");
    expect(longPage?.filter(makeModel({ slug: "x", name: "X", contextTokens: 200_000 }))).toBe(
      false,
    );
    expect(longPage?.filter(makeModel({ slug: "y", name: "Y", contextTokens: 1_000_000 }))).toBe(
      true,
    );
  });
});
