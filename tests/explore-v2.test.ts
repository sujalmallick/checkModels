import { describe, expect, it } from "vitest";
import {
  computeBlendedPricePerMtok,
  getExploreFixturePoints,
  type ChartPoint,
} from "@/lib/data/explore-fixture";
import {
  applySearchQueryToFilterState,
  clearExploreFilters,
  filterChartPoints,
  parseFilterStateFromSearchParams,
  serializeFilterStateToSearchParams,
} from "@/lib/filters";
import { parseQuery } from "@/lib/query";
import {
  buildDelaunayIndex,
  computeValueFrontier,
  createChartScales,
  findNearestNeighborInDirection,
  findNearestPoint,
  getPlottablePoints,
  selectRendererMode,
  type PlottedPoint,
} from "@/views/explore/chart-math";

describe("Explore V2 data contract & blended price", () => {
  it("computes blended price = (3 * input + output) / 4 and preserves null", () => {
    expect(computeBlendedPricePerMtok(3, 15)).toBe(6);
    expect(computeBlendedPricePerMtok(0.4, 1.6)).toBe(0.7);
    expect(computeBlendedPricePerMtok(null, 10)).toBeNull();
    expect(computeBlendedPricePerMtok(2, null)).toBeNull();
  });

  it("keeps unmeasured intelligenceIndex as null (never 0) and separates noScore strip", () => {
    const points = getExploreFixturePoints();
    const { plotted, noScore } = getPlottablePoints(points, "value");
    expect(noScore.length).toBeGreaterThan(0);
    expect(noScore.every((p) => p.intelligenceIndex === null)).toBe(true);
    expect(plotted.every((p) => p.intelligenceIndex !== null)).toBe(true);
  });

  it("never mixes Intelligence Index versions on one axis", () => {
    const points = getExploreFixturePoints();
    const mixed: ChartPoint[] = [
      ...points.slice(0, 3),
      {
        ...points[0]!,
        slug: "legacy-v2",
        intelligenceIndexVersion: "v2.0",
      },
    ];
    const { plotted } = getPlottablePoints(mixed, "value", "v3.0");
    expect(plotted.some((p) => p.slug === "legacy-v2")).toBe(false);
  });
});

describe("Explore V2 chart math: frontier, scales, delaunay, renderer threshold", () => {
  it("computes the Value frontier (sorted by blended price, strictly improving score)", () => {
    const points = getExploreFixturePoints();
    const frontier = computeValueFrontier(points);
    expect(frontier.length).toBeGreaterThan(2);

    for (let i = 1; i < frontier.length; i++) {
      expect(frontier[i]!.blendedPerMtok!).toBeGreaterThanOrEqual(frontier[i - 1]!.blendedPerMtok!);
      expect(frontier[i]!.intelligenceIndex!).toBeGreaterThan(frontier[i - 1]!.intelligenceIndex!);
    }
  });

  it("creates log X scales for value/memory and linear X scale for speed", () => {
    const points = getExploreFixturePoints().filter((p) => p.intelligenceIndex !== null);
    const pad = { top: 28, right: 32, bottom: 58, left: 68 };

    const valueScales = createChartScales(points, "value", 800, 460, pad);
    expect(valueScales.xTicks.length).toBeGreaterThanOrEqual(3);
    expect(valueScales.yTicks.length).toBeGreaterThanOrEqual(3);

    const speedScales = createChartScales(points, "speed", 800, 460, pad);
    expect(speedScales.xTicks.length).toBeGreaterThanOrEqual(3);
  });

  it("snaps to nearest point within 24px and returns null outside 24px", () => {
    const points = getExploreFixturePoints().slice(0, 3);
    const plotted: PlottedPoint[] = [
      { point: points[0]!, xVal: 1, yVal: 70, sx: 100, sy: 100 },
      { point: points[1]!, xVal: 2, yVal: 60, sx: 220, sy: 180 },
    ];
    const index = buildDelaunayIndex(plotted);

    expect(findNearestPoint(index, plotted, 118, 100, 24)?.point.slug).toBe(points[0]!.slug);
    expect(findNearestPoint(index, plotted, 150, 100, 24)).toBeNull();
  });

  it("navigates to nearest neighbor with arrow keys", () => {
    const points = getExploreFixturePoints().slice(0, 3);
    const plotted: PlottedPoint[] = [
      { point: points[0]!, xVal: 1, yVal: 70, sx: 100, sy: 100 },
      { point: points[1]!, xVal: 2, yVal: 60, sx: 200, sy: 105 },
      { point: points[2]!, xVal: 3, yVal: 50, sx: 110, sy: 220 },
    ];

    expect(findNearestNeighborInDirection(plotted, points[0]!.slug, "ArrowRight")?.point.slug).toBe(
      points[1]!.slug,
    );
    expect(findNearestNeighborInDirection(plotted, points[0]!.slug, "ArrowDown")?.point.slug).toBe(
      points[2]!.slug,
    );
  });

  it("selects Canvas renderer above 1,500 points", () => {
    expect(selectRendererMode(500)).toBe("svg");
    expect(selectRendererMode(1501)).toBe("canvas");
  });

  it("handles 500 synthetic points Delaunay lookup well under 16ms", () => {
    const base = getExploreFixturePoints()[0]!;
    const synthetic: PlottedPoint[] = Array.from({ length: 500 }, (_, i) => ({
      point: { ...base, slug: `syn-${i}` },
      xVal: 0.1 + i * 0.1,
      yVal: 40 + (i % 40),
      sx: 70 + (i % 50) * 14,
      sy: 30 + Math.floor(i / 50) * 35,
    }));

    const start = performance.now();
    const index = buildDelaunayIndex(synthetic);
    for (let i = 0; i < 100; i++) {
      findNearestPoint(index, synthetic, 120 + (i % 300), 100 + (i % 200), 24);
    }
    const elapsedPerLookup = (performance.now() - start) / 100;
    expect(elapsedPerLookup).toBeLessThan(16);
  });
});

describe("Explore V2 shared filter state & parseQuery", () => {
  it("round-trips filter state through URLSearchParams", () => {
    const params = new URLSearchParams(
      "companies=anthropic,openai&open=open&inputs=image,video&maxPrice=5&minScore=60&minContext=200000&released=90d&scored=1&q=coding",
    );
    const parsed = parseFilterStateFromSearchParams(params);
    expect(parsed.companies).toEqual(["anthropic", "openai"]);
    expect(parsed.openWeights).toBe("open");
    expect(parsed.inputTypes).toEqual(["image", "video"]);
    expect(parsed.maxPrice).toBe(5);
    expect(parsed.minScore).toBe(60);
    expect(parsed.minContext).toBe(200000);
    expect(parsed.releasedWithin).toBe("90d");
    expect(parsed.hasScore).toBe(true);
    expect(parsed.search).toBe("coding");

    const serialized = serializeFilterStateToSearchParams(parsed);
    expect(serialized.get("companies")).toBe("anthropic,openai");
    expect(serialized.get("open")).toBe("open");
    expect(serialized.get("scored")).toBe("1");
  });

  it("integrates parseQuery tokens into ExploreFilterState", () => {
    const base = clearExploreFilters();
    const updated = applySearchQueryToFilterState(base, "open weights under $4 1m vision");
    expect(updated.openWeights).toBe("open");
    expect(updated.maxPrice).toBe(4);
    expect(updated.minContext).toBe(1_000_000);
    expect(updated.inputTypes).toContain("image");

    const q = parseQuery("open weights under $4");
    expect(q.openWeights).toBe(true);
    expect(q.maxOutputPrice).toBe(4);
  });

  it("filters ChartPoint list by openWeights, company, and hasScore", () => {
    const points = getExploreFixturePoints();
    const openOnly = filterChartPoints(points, {
      ...clearExploreFilters(),
      openWeights: "open",
      hasScore: true,
    });
    expect(openOnly.length).toBeGreaterThan(0);
    expect(openOnly.every((p) => p.openWeights && p.intelligenceIndex !== null)).toBe(true);
  });

  it("plots Memory lens (blended price vs contextTokens) even when intelligenceIndex is null", () => {
    const noScores: ChartPoint[] = getExploreFixturePoints()
      .slice(0, 6)
      .map((p) => ({ ...p, intelligenceIndex: null }));

    const valueRes = getPlottablePoints(noScores, "value");
    expect(valueRes.plotted.length).toBe(0);

    const memoryRes = getPlottablePoints(noScores, "memory");
    expect(memoryRes.plotted.length).toBeGreaterThan(0);

    const pad = { top: 28, right: 32, bottom: 58, left: 68 };
    const memScales = createChartScales(memoryRes.plotted, "memory", 800, 460, pad);
    expect(memScales.xTicks.length).toBeGreaterThanOrEqual(2);
    expect(memScales.yTicks.length).toBeGreaterThanOrEqual(2);
  });
});
