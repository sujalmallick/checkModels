import { Delaunay } from "d3-delaunay";
import { scaleLinear, scaleLog, type ScaleContinuousNumeric } from "d3-scale";
import type { ChartPoint } from "@/lib/data/explore-fixture";

export type ExploreLens = "value" | "speed" | "memory" | "benchmark_cost";
export type ChartRendererMode = "svg" | "canvas";

export const CANVAS_THRESHOLD = 1500;

export function selectRendererMode(pointCount: number): ChartRendererMode {
  return pointCount > CANVAS_THRESHOLD ? "canvas" : "svg";
}

export interface ChartPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface LensConfig {
  id: ExploreLens;
  label: string;
  xLabel: string;
  xUnit: string;
  isLogX: boolean;
  getX: (p: ChartPoint) => number | null;
  formatTickX: (v: number) => string;
  yLabel: string | null;
  yUnit: string | null;
  isLogY: boolean;
  getY: (p: ChartPoint) => number | null;
  formatTickY: (v: number) => string;
}

const formatPriceTick = (v: number) =>
  v < 1 ? `$${v.toFixed(2).replace(/0$/, "")}` : `$${v}`;

export const LENS_CONFIGS: Record<ExploreLens, LensConfig> = {
  value: {
    id: "value",
    label: "Value",
    xLabel: "Blended Price (3×in + out) / 4",
    xUnit: "USD / 1M tokens · log",
    isLogX: true,
    getX: (p) => p.blendedPerMtok,
    formatTickX: formatPriceTick,
    yLabel: null,
    yUnit: null,
    isLogY: false,
    getY: (p) => p.intelligenceIndex,
    formatTickY: (v) => `${v}`,
  },
  speed: {
    id: "speed",
    label: "Speed",
    xLabel: "Output Speed (performance_v3)",
    xUnit: "tokens / sec",
    isLogX: false,
    getX: (p) => p.speedTokensPerSec,
    formatTickX: (v) => `${Math.round(v)}`,
    yLabel: null,
    yUnit: null,
    isLogY: false,
    getY: (p) => p.intelligenceIndex,
    formatTickY: (v) => `${v}`,
  },
  memory: {
    id: "memory",
    label: "Memory",
    xLabel: "Context Window",
    xUnit: "tokens · log",
    isLogX: true,
    getX: (p) => p.contextTokens,
    formatTickX: (v) =>
      v >= 1_000_000
        ? `${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1)}M`
        : `${Math.round(v / 1_000)}K`,
    yLabel: "Blended Price",
    yUnit: "USD / 1M tokens · log",
    isLogY: true,
    getY: (p) => p.blendedPerMtok,
    formatTickY: formatPriceTick,
  },
  benchmark_cost: {
    id: "benchmark_cost",
    label: "Benchmark cost",
    xLabel: "Benchmark Run Cost",
    xUnit: "USD · log",
    isLogX: true,
    getX: (p) => p.benchmarkCostUsd,
    formatTickX: (v) => `$${v < 10 ? v.toFixed(1).replace(/\.0$/, "") : Math.round(v)}`,
    yLabel: null,
    yUnit: null,
    isLogY: false,
    getY: (p) => p.intelligenceIndex,
    formatTickY: (v) => `${v}`,
  },
};

export interface PlottedPoint {
  point: ChartPoint;
  xVal: number;
  yVal: number;
  sx: number;
  sy: number;
}

export function getPlottablePoints(
  points: ChartPoint[],
  lens: ExploreLens,
  indexVersion?: string,
): { plotted: ChartPoint[]; noScore: ChartPoint[]; activeVersion: string | null } {
  const config = LENS_CONFIGS[lens];
  const noScore: ChartPoint[] = [];
  const scored: ChartPoint[] = [];

  if (lens === "memory") {
    const plotted: ChartPoint[] = [];
    for (const p of points) {
      const xVal = config.getX(p);
      const yVal = config.getY(p);
      if (xVal === null || xVal <= 0 || yVal === null || yVal <= 0) {
        continue;
      }
      plotted.push(p);
    }
    return { plotted, noScore: [], activeVersion: null };
  }

  for (const p of points) {
    if (p.intelligenceIndex === null) {
      noScore.push(p);
      continue;
    }
    if (indexVersion && p.intelligenceIndexVersion !== indexVersion) {
      continue;
    }
    const xVal = config.getX(p);
    if (xVal === null || xVal <= 0) {
      continue;
    }
    scored.push(p);
  }

  const activeVersion =
    indexVersion ?? (scored.length > 0 ? scored[0]!.intelligenceIndexVersion : null);
  const versionSafe = activeVersion
    ? scored.filter((p) => p.intelligenceIndexVersion === activeVersion)
    : scored;

  return { plotted: versionSafe, noScore, activeVersion };
}

/**
 * Value frontier: sort by blended price ascending, keep points that strictly beat
 * the best Intelligence Index score seen so far.
 */
export function computeValueFrontier(points: ChartPoint[]): ChartPoint[] {
  const valid = points
    .filter(
      (p) => p.blendedPerMtok !== null && p.blendedPerMtok > 0 && p.intelligenceIndex !== null,
    )
    .sort((a, b) => (a.blendedPerMtok ?? 0) - (b.blendedPerMtok ?? 0));

  const frontier: ChartPoint[] = [];
  let bestScore = -Infinity;
  for (const p of valid) {
    const score = p.intelligenceIndex ?? -Infinity;
    if (score > bestScore) {
      frontier.push(p);
      bestScore = score;
    }
  }
  return frontier;
}

export interface ChartScales {
  xScale: ScaleContinuousNumeric<number, number>;
  yScale: ScaleContinuousNumeric<number, number>;
  xTicks: number[];
  yTicks: number[];
}

export function createChartScales(
  points: ChartPoint[],
  lens: ExploreLens,
  width: number,
  height: number,
  pad: ChartPadding,
): ChartScales {
  const config = LENS_CONFIGS[lens];
  const innerW = Math.max(100, width - pad.left - pad.right);
  const innerH = Math.max(100, height - pad.top - pad.bottom);

  const xValues = points.map((p) => config.getX(p)).filter((v): v is number => v !== null && v > 0);
  const yValues = points
    .map((p) => config.getY(p))
    .filter((v): v is number => v !== null && (!config.isLogY || v > 0));

  const minX = xValues.length > 0 ? Math.min(...xValues) : 0.1;
  const maxX = xValues.length > 0 ? Math.max(...xValues) : 40;
  const minY = yValues.length > 0 ? Math.min(...yValues) : 35;
  const maxY = yValues.length > 0 ? Math.max(...yValues) : 80;

  let xScale: ScaleContinuousNumeric<number, number>;
  let xTicks: number[];

  if (config.isLogX) {
    const domainMin = Math.max(0.01, minX * 0.72);
    const domainMax = maxX * 1.35;
    xScale = scaleLog()
      .domain([domainMin, domainMax])
      .range([pad.left, pad.left + innerW]);

    if (lens === "memory") {
      xTicks = [64_000, 128_000, 256_000, 512_000, 1_000_000, 2_000_000].filter(
        (t) => t >= domainMin * 0.9 && t <= domainMax * 1.05,
      );
    } else if (lens === "benchmark_cost") {
      xTicks = [1, 2, 5, 10, 25, 50, 100].filter(
        (t) => t >= domainMin * 0.9 && t <= domainMax * 1.05,
      );
    } else {
      const priceTicks =
        width < 460 ? [0.1, 0.5, 1, 2, 5, 10, 25, 50] : [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50];
      xTicks = priceTicks.filter((t) => t >= domainMin * 0.85 && t <= domainMax * 1.1);
    }
    if (xTicks.length < 2) {
      xTicks = xScale.ticks(5);
    }
  } else {
    const domainMin = Math.max(0, Math.floor((minX * 0.8) / 10) * 10);
    const domainMax = Math.ceil((maxX * 1.12) / 10) * 10;
    xScale = scaleLinear()
      .domain([domainMin, domainMax])
      .nice()
      .range([pad.left, pad.left + innerW]);
    xTicks = xScale.ticks(6);
  }

  let yScale: ScaleContinuousNumeric<number, number>;
  let yTicks: number[];

  if (config.isLogY) {
    const domainMin = Math.max(0.01, (yValues.length > 0 ? minY : 0.1) * 0.72);
    const domainMax = (yValues.length > 0 ? maxY : 40) * 1.35;
    yScale = scaleLog()
      .domain([domainMin, domainMax])
      .range([pad.top + innerH, pad.top]);
    const priceTicks = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50];
    yTicks = priceTicks.filter((t) => t >= domainMin * 0.85 && t <= domainMax * 1.1);
    if (yTicks.length < 2) {
      yTicks = yScale.ticks(5);
    }
  } else {
    const yDomainMin = Math.max(0, Math.floor((minY - 5) / 5) * 5);
    const yDomainMax = Math.ceil((maxY + 4) / 5) * 5;
    yScale = scaleLinear()
      .domain([yDomainMin, yDomainMax])
      .nice()
      .range([pad.top + innerH, pad.top]);
    yTicks = yScale.ticks(6);
  }

  return { xScale, yScale, xTicks, yTicks };
}

export function buildDelaunayIndex(plotted: PlottedPoint[]): Delaunay<PlottedPoint> | null {
  if (plotted.length === 0) return null;
  return Delaunay.from(
    plotted,
    (d) => d.sx,
    (d) => d.sy,
  );
}

export function findNearestPoint(
  delaunay: Delaunay<PlottedPoint> | null,
  plotted: PlottedPoint[],
  x: number,
  y: number,
  maxRadiusPx: number = 24,
): PlottedPoint | null {
  if (!delaunay || plotted.length === 0) return null;
  const idx = delaunay.find(x, y);
  if (idx < 0 || idx >= plotted.length) return null;
  const candidate = plotted[idx]!;
  const dist = Math.hypot(candidate.sx - x, candidate.sy - y);
  return dist <= maxRadiusPx ? candidate : null;
}

export function findNearestNeighborInDirection(
  plotted: PlottedPoint[],
  currentSlug: string | null,
  direction: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
): PlottedPoint | null {
  if (plotted.length === 0) return null;
  const current = currentSlug ? plotted.find((p) => p.point.slug === currentSlug) : null;
  if (!current) {
    // Pick leftmost-topmost or first point
    return plotted[0] ?? null;
  }

  let best: PlottedPoint | null = null;
  let bestScore = Infinity;

  for (const candidate of plotted) {
    if (candidate.point.slug === current.point.slug) continue;
    const dx = candidate.sx - current.sx;
    const dy = candidate.sy - current.sy;

    const valid =
      (direction === "ArrowRight" && dx > 2) ||
      (direction === "ArrowLeft" && dx < -2) ||
      (direction === "ArrowDown" && dy > 2) ||
      (direction === "ArrowUp" && dy < -2);

    if (!valid) continue;

    const primary =
      direction === "ArrowLeft" || direction === "ArrowRight" ? Math.abs(dx) : Math.abs(dy);
    const cross =
      direction === "ArrowLeft" || direction === "ArrowRight" ? Math.abs(dy) : Math.abs(dx);
    const weightedDist = primary + cross * 1.8;

    if (weightedDist < bestScore) {
      bestScore = weightedDist;
      best = candidate;
    }
  }

  return best;
}

export interface LabelBox {
  slug: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Simple greedy label collision avoidance: places labels for priority models
 * (frontier, hovered, pinned, search matches) only when their bounding box
 * does not overlap already-placed labels.
 */
export function selectVisibleLabels(
  plotted: PlottedPoint[],
  prioritySlugs: Set<string>,
  bounds: { left: number; right: number; top: number; bottom: number },
): Map<string, { x: number; y: number; anchor: "start" | "end" }> {
  const placed: LabelBox[] = [];
  const visible = new Map<string, { x: number; y: number; anchor: "start" | "end" }>();

  const candidates = plotted.filter((p) => prioritySlugs.has(p.point.slug));

  for (const item of candidates) {
    const labelW = Math.min(148, item.point.name.length * 6.8 + 12);
    const labelH = 18;
    const placeRight = item.sx + 10 + labelW <= bounds.right;
    const boxX = placeRight ? item.sx + 10 : item.sx - 10 - labelW;
    const boxY = Math.max(bounds.top + 4, Math.min(bounds.bottom - labelH - 4, item.sy - 9));

    const overlaps = placed.some(
      (b) =>
        boxX < b.x + b.width + 4 &&
        boxX + labelW + 4 > b.x &&
        boxY < b.y + b.height + 3 &&
        boxY + labelH + 3 > b.y,
    );

    if (!overlaps) {
      placed.push({ slug: item.point.slug, x: boxX, y: boxY, width: labelW, height: labelH });
      visible.set(item.point.slug, {
        x: placeRight ? item.sx + 10 : item.sx - 10,
        y: boxY + 12,
        anchor: placeRight ? "start" : "end",
      });
    }
  }

  return visible;
}
