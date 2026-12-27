import { describe, expect, it } from "vitest";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import { MODELS } from "@/lib/data/models";
import { DEFAULT_EXPLORE_FILTER_STATE, filterChartPoints } from "@/lib/filters";
import { parseQuery } from "@/lib/query";
import { filterAndSortModels } from "@/lib/query/filter-models";
import { formatCompareMarkdown } from "@/lib/compare-matrix";
import { recommendModels } from "@/lib/use-picker";
import { buildModelJsonLd, buildSubpageMetadata, SITE_URL } from "@/lib/seo";
import {
  computeValueFrontier,
  createChartScales,
  getPlottablePoints,
} from "@/views/explore/chart-math";

const samplePoint = (overrides: Partial<ChartPoint>): ChartPoint => ({
  slug: "m1",
  externalSlug: "m1",
  name: "Model 1",
  companySlug: "openai",
  companyName: "OpenAI",
  inputPerMtok: 1,
  outputPerMtok: 2,
  blendedPerMtok: 1.25,
  intelligenceIndex: 70,
  intelligenceIndexName: "AA Index",
  intelligenceIndexVersion: "v3",
  highestEffortVariant: "default",
  speedTokensPerSec: null,
  contextTokens: 128_000,
  benchmarkCostUsd: null,
  openWeights: false,
  modalitiesIn: ["text"],
  releasedAt: "2026-06-01",
  measuredAt: "2026-06-01",
  bestFor: "General",
  sourceUrl: "https://example.com",
  ...overrides,
});

describe("Wave 7: caching, filters, chart math, domain logic & SEO", () => {
  it("filterChartPoints rejects non-finite NaN/Infinity numeric values", () => {
    const pts = [
      samplePoint({ slug: "nan-out", outputPerMtok: Number.NaN }),
      samplePoint({ slug: "inf-blend", blendedPerMtok: Number.POSITIVE_INFINITY }),
      samplePoint({ slug: "nan-score", intelligenceIndex: Number.NaN }),
      samplePoint({ slug: "valid", outputPerMtok: 2, blendedPerMtok: 1, intelligenceIndex: 70 }),
    ];
    const filtered = filterChartPoints(pts, {
      ...DEFAULT_EXPLORE_FILTER_STATE,
      search: "under $5",
      maxPrice: 5,
      minScore: 50,
    });
    expect(filtered.map((p) => p.slug)).toEqual(["valid"]);
  });

  it("chart-math avoids log-scale domain inversion for ultra-cheap models and separates index versions", () => {
    const ultraCheap = [
      samplePoint({ slug: "tiny-1", blendedPerMtok: 0.002, intelligenceIndex: 50 }),
      samplePoint({ slug: "tiny-2", blendedPerMtok: 0.004, intelligenceIndex: 60 }),
    ];
    const scales = createChartScales(ultraCheap, "value", 600, 400, {
      top: 20,
      right: 20,
      bottom: 40,
      left: 50,
    });
    const [dMin, dMax] = scales.xScale.domain() as [number, number];
    expect(dMax).toBeGreaterThan(dMin);
    expect(Number.isFinite(scales.xScale(0.003))).toBe(true);

    const mixed = [
      samplePoint({
        slug: "v2-high",
        blendedPerMtok: 1,
        intelligenceIndex: 99,
        intelligenceIndexVersion: "v2",
      }),
      samplePoint({
        slug: "v3-a",
        blendedPerMtok: 1,
        intelligenceIndex: 60,
        intelligenceIndexVersion: "v3",
      }),
      samplePoint({
        slug: "v3-b",
        blendedPerMtok: 2,
        intelligenceIndex: 75,
        intelligenceIndexVersion: "v3",
      }),
    ];
    const { activeVersion, plotted } = getPlottablePoints(mixed, "value");
    expect(activeVersion).toBe("v3");
    expect(plotted.map((p) => p.slug)).toEqual(["v3-a", "v3-b"]);

    const frontier = computeValueFrontier(mixed);
    expect(frontier.map((p) => p.slug)).toEqual(["v3-a", "v3-b"]);
  });

  it("REASONING_RE uses word boundaries and does not match 'main', 'domain', or 'email'", () => {
    const decoy = {
      ...MODELS[0]!,
      slug: "decoy-main",
      name: "Plain Helper",
      tier: "Standard",
      family: "chat",
      bestFor: "Drafting email on your main domain",
      description: "Simple text helper",
    };
    const res = filterAndSortModels([decoy], { rawQuery: "reasoning" });
    expect(res).toEqual([]);
  });

  it("parseQuery keeps rejected negative prices, strips 'tokens', and does not invert '< 200k'", () => {
    const neg = parseQuery("<= -2");
    expect(neg.maxOutputPrice).toBeNull();
    expect(neg.textTerms).toBe("<= -2");

    const withTokens = parseQuery("under $10/1m tokens");
    expect(withTokens.maxOutputPrice).toBe(10);
    expect(withTokens.textTerms).toBe("");

    const upperCtx = parseQuery("< 200k");
    expect(upperCtx.minContextTokens).toBeNull();
  });

  it("recommendModels excludes non-text-output models", () => {
    const imgOnly = {
      ...MODELS[0]!,
      slug: "img-gen-only",
      name: "Image Studio",
      modalitiesOut: ["image"],
      bestFor: "Coding diagrams",
      outputPerMtok: 0.5,
      status: "active",
    };
    const textModel = {
      ...MODELS[0]!,
      slug: "text-coder",
      name: "Text Coder",
      modalitiesOut: ["text"],
      bestFor: "Coding agents",
      outputPerMtok: 0.5,
      status: "active",
    };
    const picks = recommendModels([imgOnly, textModel], {
      task: "coding",
      privacy: "any",
      budget: "any",
    });
    expect(picks.map((m) => m.slug)).toEqual(["text-coder"]);
  });

  it("formatCompareMarkdown escapes pipes/backslashes without HTML-escaping angle brackets inside API ID code spans", () => {
    const md = formatCompareMarkdown([{ ...MODELS[0]!, apiId: "org/model<v1>|a\\b" }]);
    expect(md).toContain("`org/model<v1>\\|a\\\\b`");
    expect(md).not.toContain("&lt;");
    expect(md).not.toContain("&gt;");
  });

  it("buildSubpageMetadata and buildModelJsonLd emit complete OG/Twitter and UnitPriceSpecification", () => {
    const meta = buildSubpageMetadata({
      title: "Benchmarks Explained | checkModels",
      description: "Guide",
      path: "/benchmarks",
    });
    expect(meta.openGraph.url).toBe(`${SITE_URL}/benchmarks`);
    expect(meta.openGraph.siteName).toBe("checkModels");
    expect(meta.twitter.card).toBe("summary_large_image");

    const priced = MODELS.find((m) => m.inputPerMtok !== null && m.outputPerMtok !== null)!;
    const ld = buildModelJsonLd(priced) as {
      offers?: {
        priceSpecification?: { referenceQuantity?: { value?: number; unitText?: string } };
      };
    };
    expect(ld.offers?.priceSpecification?.referenceQuantity).toEqual({
      "@type": "QuantitativeValue",
      value: 1_000_000,
      unitText: "output tokens",
    });
  });
});
