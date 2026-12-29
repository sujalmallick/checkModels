import { describe, expect, it } from "vitest";
import { MODELS } from "@/lib/data/models";
import type { ModelItem } from "@/lib/data/types";
import {
  MAX_COMPARE_MODELS,
  alignBenchmarks,
  findWinnerIndexes,
  formatCompareMarkdown,
  summarizeModelDelta,
} from "@/lib/compare-matrix";

function makeModel(overrides: Partial<ModelItem> & { slug: string; name: string }): ModelItem {
  return {
    ...MODELS[0]!,
    scores: [],
    ...overrides,
  };
}

describe("findWinnerIndexes", () => {
  it("highlights lowest/highest only when at least 2 finite values differ", () => {
    expect(findWinnerIndexes([10], "min")).toEqual([]);
    expect(findWinnerIndexes([5, 5], "min")).toEqual([]);
    expect(findWinnerIndexes([null, 5], "min")).toEqual([]);
    expect(findWinnerIndexes([1, 4, 2], "min")).toEqual([0]);
    expect(findWinnerIndexes([1, 4, 4], "max")).toEqual([1, 2]);
    expect(findWinnerIndexes([null, 2, 8], "min")).toEqual([1]);
  });
});

describe("summarizeModelDelta", () => {
  it("produces short plain-English deltas for price, speed, and intelligence", () => {
    const base = makeModel({
      slug: "base",
      name: "Base Model",
      inputPerMtok: 4,
      outputPerMtok: 16,
      speedTokensPerSec: 50,
      intelligenceIndex: 60,
    });
    const fasterCheaper = makeModel({
      slug: "fast",
      name: "Fast Model",
      inputPerMtok: 2,
      outputPerMtok: 8,
      speedTokensPerSec: 100,
      intelligenceIndex: 64,
    });

    expect(summarizeModelDelta(base, fasterCheaper)).toEqual([
      "50% cheaper",
      "2× faster",
      "+4 pts",
    ]);
  });

  it("omits deltas when either model lacks the value", () => {
    const base = makeModel({
      slug: "base",
      name: "Base",
      inputPerMtok: null,
      outputPerMtok: null,
      speedTokensPerSec: null,
      intelligenceIndex: null,
    });
    const other = makeModel({
      slug: "other",
      name: "Other",
      inputPerMtok: 1,
      outputPerMtok: 5,
      speedTokensPerSec: 80,
      intelligenceIndex: 55,
    });
    expect(summarizeModelDelta(base, other)).toEqual([]);
  });
});

describe("alignBenchmarks", () => {
  it("aligns matching benchmark names side by side and picks the winner", () => {
    const a = makeModel({
      slug: "a",
      name: "Model A",
      scores: [
        {
          benchmarkSlug: "swe-bench-verified",
          benchmarkName: "SWE-bench Verified",
          publisher: "Lab",
          kind: "lab",
          valueText: "60%",
          valueNum: 60,
          unit: "%",
          measuredAt: "2026-12-01",
          sourceUrl: "https://example.com/a",
          glossaryNote: "",
        },
      ],
    });
    const b = makeModel({
      slug: "b",
      name: "Model B",
      scores: [
        {
          benchmarkSlug: "swe-bench-verified",
          benchmarkName: "SWE-bench Verified",
          publisher: "Lab",
          kind: "lab",
          valueText: "72%",
          valueNum: 72,
          unit: "%",
          measuredAt: "2026-12-01",
          sourceUrl: "https://example.com/b",
          glossaryNote: "",
        },
      ],
    });

    const rows = alignBenchmarks([a, b]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.label).toBe("SWE-bench Verified");
    expect(rows[0]!.winnerIndexes).toEqual([1]);

    const withNote = makeModel({
      slug: "note",
      name: "Model Note",
      scores: [
        {
          benchmarkSlug: "seed-reported-notes",
          benchmarkName: "Reported Benchmarks",
          publisher: "Lab",
          kind: "lab",
          valueText: "Lab-reported: vague prose summary",
          valueNum: null,
          unit: null,
          measuredAt: "2026-12-01",
          sourceUrl: "https://example.com/n",
          glossaryNote: "",
        },
      ],
    });
    expect(alignBenchmarks([withNote])).toEqual([]);
  });
});

describe("formatCompareMarkdown", () => {
  it("supports up to 4 models, returns empty string for zero models, escapes special chars, and includes checked date, source link, and optional monthly cost", () => {
    expect(MAX_COMPARE_MODELS).toBe(4);
    expect(formatCompareMarkdown([])).toBe("");
    const m = makeModel({
      slug: "pipe",
      name: "Model \\| Pro",
      apiId: "model-pipe-v1",
      cachedInputPerMtok: 0.25,
      priceCheckedAt: "2026-12-20",
      priceSourceUrl: "https://example.com/pricing",
      priceSourcePublisher: "Example Lab",
    });
    const md = formatCompareMarkdown([m], { monthlyEstimates: [42.5] });
    expect(md).toContain("Model \\\\\\| Pro");
    expect(md).toContain("Cached input (1M)");
    expect(md).toContain("`model-pipe-v1`");
    expect(md).toContain("| Est. monthly cost (30d) | $42.50 |");
    expect(md).toContain("| Price checked | 2026-12-20 |");
    expect(md).toContain("| Pricing source | [Example Lab](https://example.com/pricing) |");
    expect(md).toContain("| Access | Closed |");
  });
});
