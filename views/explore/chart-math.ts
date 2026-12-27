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

const formatPriceTick = (v: number) => {
  if (v < 0.1) return `$${Number(v.toFixed(3))}`;
  if (v < 1) return `$${Number(v.toFixed(2))}`;
  return `$${Number(v.toFixed(1))}`;
};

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
    xLabel: "Output Speed",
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

function pickDominantVersion(points: ChartPoint[]): string | null {
  const counts = new Map<string, number>();
  for (const p of points) {
    if (!p.intelligenceIndexVersion) continue;
    counts.set(p.intelligenceIndexVersion, (counts.get(p.intelligenceIndexVersion) ?? 0) + 1);
  }
  let bestVersion: string | null = null;
  let bestCount = 0;
  for (const [ver, cnt] of counts) {
    if (cnt > bestCount || (cnt === bestCount && bestVersion !== null && ver > bestVersion)) {
      bestVersion = ver;
      bestCount = cnt;
    }
  }
  return bestVersion;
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
      if (
        xVal === null ||
        !Number.isFinite(xVal) ||
        xVal <= 0 ||
        yVal === null ||
        !Number.isFinite(yVal) ||
        yVal <= 0
      ) {
        continue;
      }
      plotted.push(p);
    }
    return { plotted, noScore: [], activeVersion: null };
  }

  for (const p of points) {
    if (p.intelligenceIndex === null || !Number.isFinite(p.intelligenceIndex)) {
      noScore.push(p);
      continue;
    }
    if (indexVersion && p.intelligenceIndexVersion !== indexVersion) {
      continue;
    }
    const xVal = config.getX(p);
    if (xVal === null || !Number.isFinite(xVal) || xVal <= 0) {
      continue;
    }
    scored.push(p);
  }

  const activeVersion = indexVersion ?? pickDominantVersion(scored);
  const versionSafe = activeVersion
    ? scored.filter((p) => p.intelligenceIndexVersion === activeVersion)
    : scored;

  return { plotted: versionSafe, noScore, activeVersion };
}

/**
 * Value frontier: sort by blended price ascending, keep points that strictly beat
 * the best Intelligence Index score seen so far within a single index version.
 */
export function computeValueFrontier(points: ChartPoint[], indexVersion?: string): ChartPoint[] {
  const finiteScored = points.filter(
    (p) =>
      p.blendedPerMtok !== null &&
      Number.isFinite(p.blendedPerMtok) &&
      p.blendedPerMtok > 0 &&
      p.intelligenceIndex !== null &&
      Number.isFinite(p.intelligenceIndex),
  );
  const activeVersion = indexVersion ?? pickDominantVersion(finiteScored);
  const valid = (
    activeVersion
      ? finiteScored.filter((p) => p.intelligenceIndexVersion === activeVersion)
      : finiteScored
  ).sort((a, b) => (a.blendedPerMtok ?? 0) - (b.blendedPerMtok ?? 0));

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

  const xValues = points
    .map((p) => config.getX(p))
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
  const yValues = points
    .map((p) => config.getY(p))
    .filter((v): v is number => v !== null && Number.isFinite(v) && (!config.isLogY || v > 0));

  const minX = xValues.length > 0 ? Math.min(...xValues) : 0.1;
  const maxX = xValues.length > 0 ? Math.max(...xValues) : 40;
  const minY = yValues.length > 0 ? Math.min(...yValues) : 35;
  const maxY = yValues.length > 0 ? Math.max(...yValues) : 80;

  let xScale: ScaleContinuousNumeric<number, number>;
  let xTicks: number[];

  if (config.isLogX) {
    const domainMin = Math.max(0.001, minX * 0.72);
    const domainMax = Math.max(domainMin * 1.5, maxX * 1.35);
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
    const domainMin = Math.max(0.001, (yValues.length > 0 ? minY : 0.1) * 0.72);
    const domainMax = Math.max(domainMin * 1.5, (yValues.length > 0 ? maxY : 40) * 1.35);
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

/**
 * Filters numeric ticks so adjacent rendered labels are separated by at least
 * `minGapPx` pixels (prevents log-scale tick collisions on narrow screens).
 */
export function thinTicksByPixelGap(
  ticks: number[],
  scale: (value: number) => number,
  minGapPx: number = 42,
): number[] {
  const sorted = [...ticks].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const kept: number[] = [];
  let lastPos = -Infinity;
  for (const tick of sorted) {
    const pos = scale(tick);
    if (!Number.isFinite(pos)) continue;
    if (kept.length === 0 || Math.abs(pos - lastPos) >= minGapPx) {
      kept.push(tick);
      lastPos = pos;
    }
  }
  return kept;
}

function fnv1aHash(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic horizontal jitter in [-spreadPx, +spreadPx] so models sharing
 * discrete context tiers (128K, 200K, 1M) spread cleanly instead of stacking.
 */
export function computeMemoryJitterPx(slug: string, spreadPx: number = 10): number {
  if (!slug || spreadPx <= 0) return 0;
  const normalized = (fnv1aHash(slug) % 10_000) / 10_000;
  return Number(((normalized * 2 - 1) * spreadPx).toFixed(2));
}

export interface ExcludedBreakdown {
  total: number;
  missingPrice: number;
  freeZeroPrice: number;
  missingContext: number;
  missingScore: number;
  missingSpeed: number;
}

/**
 * Returns honest counts of models excluded from the active scatter lens so
 * nothing disappears silently (including unpriced/$0 models in Memory).
 */
export function getExcludedBreakdown(points: ChartPoint[], lens: ExploreLens): ExcludedBreakdown {
  const result: ExcludedBreakdown = {
    total: 0,
    missingPrice: 0,
    freeZeroPrice: 0,
    missingContext: 0,
    missingScore: 0,
    missingSpeed: 0,
  };

  for (const p of points) {
    let excluded = false;
    if (lens === "memory") {
      if (p.contextTokens === null || p.contextTokens <= 0) {
        result.missingContext += 1;
        excluded = true;
      } else if (p.blendedPerMtok === null) {
        result.missingPrice += 1;
        excluded = true;
      } else if (p.blendedPerMtok <= 0) {
        result.freeZeroPrice += 1;
        excluded = true;
      }
    } else {
      if (p.intelligenceIndex === null) {
        result.missingScore += 1;
        excluded = true;
      } else if (lens === "value" && p.blendedPerMtok === null) {
        result.missingPrice += 1;
        excluded = true;
      } else if (lens === "value" && p.blendedPerMtok !== null && p.blendedPerMtok <= 0) {
        result.freeZeroPrice += 1;
        excluded = true;
      } else if (lens === "speed" && (p.speedTokensPerSec === null || p.speedTokensPerSec <= 0)) {
        result.missingSpeed += 1;
        excluded = true;
      } else if (
        lens === "benchmark_cost" &&
        (p.benchmarkCostUsd === null || p.benchmarkCostUsd <= 0)
      ) {
        result.missingPrice += 1;
        excluded = true;
      }
    }
    if (excluded) result.total += 1;
  }

  return result;
}

/**
 * LiveBench-inspired dominance ("kill zone"): returns slugs strictly dominated
 * by `targetSlug` on the active lens (worse or equal on both axes, strictly worse on at least one).
 */
export function computeDominatedSlugs(
  points: ChartPoint[],
  targetSlug: string | null,
  lens: ExploreLens,
): Set<string> {
  const dominated = new Set<string>();
  if (!targetSlug) return dominated;

  const config = LENS_CONFIGS[lens];
  const target = points.find((p) => p.slug === targetSlug);
  if (!target) return dominated;

  const tx = config.getX(target);
  const ty = config.getY(target);
  if (tx === null || ty === null) return dominated;

  for (const p of points) {
    if (p.slug === targetSlug) continue;
    const x = config.getX(p);
    const y = config.getY(p);
    if (x === null || y === null) continue;

    if (lens === "memory") {
      // Better = larger context (higher X) AND lower blended price (lower Y)
      if (x <= tx && y >= ty && (x < tx || y > ty)) {
        dominated.add(p.slug);
      }
    } else if (lens === "speed") {
      // Better = faster speed (higher X) AND higher score (higher Y)
      if (x <= tx && y <= ty && (x < tx || y < ty)) {
        dominated.add(p.slug);
      }
    } else {
      // value & benchmark_cost: better = lower cost (lower X) AND higher score (higher Y)
      if (x >= tx && y <= ty && (x > tx || y < ty)) {
        dominated.add(p.slug);
      }
    }
  }

  return dominated;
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
