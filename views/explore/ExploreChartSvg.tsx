"use client";

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { getCompanyPalette } from "@/lib/brand";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import type { CompanySlug } from "@/lib/data/types";
import {
  buildDelaunayIndex,
  computeDominatedSlugs,
  computeMemoryJitterPx,
  computeValueFrontier,
  createChartScales,
  findNearestNeighborInDirection,
  findNearestPoint,
  LENS_CONFIGS,
  selectVisibleLabels,
  thinTicksByPixelGap,
  type ChartPadding,
  type ExploreLens,
  type PlottedPoint,
} from "./chart-math";
import { ExplorePeekCard } from "./ExplorePeekCard";

export const COMPANY_COLORS: Record<CompanySlug, string> = {
  anthropic: "#D97757",
  openai: "#10A37F",
  google: "#3186FF",
  deepseek: "#4D6BFE",
  meta: "#0082FB",
  mistral: "#FA500F",
  xai: "#9B978E",
  cohere: "#5FB396",
  qwen: "#6950EF",
  "alibaba-qwen": "#7B61FF",
  perplexity: "#1FB8CD",
  moonshot: "#38BDF8",
  "z-ai": "#EC4899",
  minimax: "#F59E0B",
  microsoft: "#00A4EF",
  amazon: "#FF9900",
  nvidia: "#76B900",
  tencent: "#0EA5B7",
  xiaomi: "#FF6900",
  thinkingmachines: "#B794F4",
  liquid: "#0284C7",
};

function getCompanyDotColor(slug: string): string {
  return COMPANY_COLORS[slug] ?? getCompanyPalette(slug).accent;
}

type MarkerShape = "circle" | "square" | "diamond" | "triangle";

const COMPANY_SHAPES: Record<CompanySlug, MarkerShape> = {
  anthropic: "circle",
  openai: "diamond",
  google: "square",
  deepseek: "triangle",
  meta: "circle",
  mistral: "square",
  xai: "diamond",
  cohere: "triangle",
  qwen: "circle",
  "alibaba-qwen": "circle",
  perplexity: "diamond",
  moonshot: "square",
  "z-ai": "triangle",
  minimax: "circle",
  microsoft: "square",
  amazon: "diamond",
  nvidia: "triangle",
  tencent: "circle",
  xiaomi: "square",
  thinkingmachines: "diamond",
  liquid: "triangle",
};

export interface ChartRendererProps {
  points: ChartPoint[];
  lens: ExploreLens;
  pinnedSlugs: string[];
  searchHighlightSlugs: Set<string>;
  highlightedSlug?: string | null;
  showFrontier: boolean;
  fadeNonFrontier: boolean;
  selectedCompanies?: CompanySlug[];
  onToggleCompany?: (slug: CompanySlug) => void;
  onTogglePin: (slug: string) => void;
  onUnpinAll: () => void;
}

const PAD: ChartPadding = { top: 32, right: 24, bottom: 40, left: 52 };
const CHART_HEIGHT = 400;

function MarkerGlyph({
  shape,
  cx,
  cy,
  r,
  fill,
  stroke,
  strokeWidth,
  opacity,
}: {
  shape: MarkerShape;
  cx: number;
  cy: number;
  r: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
}) {
  if (shape === "square") {
    return (
      <rect
        x={cx - r}
        y={cy - r}
        width={r * 2}
        height={r * 2}
        rx={2}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        opacity={opacity}
      />
    );
  }
  if (shape === "diamond") {
    const d = `M ${cx} ${cy - r * 1.25} L ${cx + r * 1.25} ${cy} L ${cx} ${cy + r * 1.25} L ${cx - r * 1.25} ${cy} Z`;
    return <path d={d} fill={fill} stroke={stroke} strokeWidth={strokeWidth} opacity={opacity} />;
  }
  if (shape === "triangle") {
    const h = r * 1.2;
    const d = `M ${cx} ${cy - h} L ${cx + h} ${cy + h * 0.85} L ${cx - h} ${cy + h * 0.85} Z`;
    return <path d={d} fill={fill} stroke={stroke} strokeWidth={strokeWidth} opacity={opacity} />;
  }
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      opacity={opacity}
    />
  );
}

interface StaticPlotLayerProps {
  width: number;
  height: number;
  lens: ExploreLens;
  transformedPoints: PlottedPoint[];
  frontierSlugs: Set<string>;
  dominatedSlugs: Set<string>;
  frontierPathD: string;
  showFrontier: boolean;
  fadeNonFrontier: boolean;
  pinnedSlugs: string[];
  highlightedSlug: string | null;
  searchHighlightSlugs: Set<string>;
  xTicks: number[];
  yTicks: number[];
  xScaleTransformed: (v: number) => number;
  yScaleTransformed: (v: number) => number;
  onDotTouchTap: (slug: string) => void;
}

const StaticPlotLayer = memo(function StaticPlotLayer({
  width,
  height,
  lens,
  transformedPoints,
  frontierSlugs,
  dominatedSlugs,
  frontierPathD,
  showFrontier,
  fadeNonFrontier,
  pinnedSlugs,
  highlightedSlug,
  searchHighlightSlugs,
  xTicks,
  yTicks,
  xScaleTransformed,
  yScaleTransformed,
  onDotTouchTap,
}: StaticPlotLayerProps) {
  const clipId = useId();
  const config = LENS_CONFIGS[lens];
  const innerRight = width - PAD.right;
  const innerBottom = height - PAD.bottom;
  const innerW = Math.max(10, innerRight - PAD.left);
  const innerH = Math.max(10, innerBottom - PAD.top);

  const pointBySlug = useMemo(
    () => new Map(transformedPoints.map((t) => [t.point.slug, t])),
    [transformedPoints],
  );

  const prioritySlugs = useMemo(() => {
    const set = new Set<string>(pinnedSlugs);
    if (highlightedSlug) set.add(highlightedSlug);
    for (const s of frontierSlugs) set.add(s);
    for (const s of searchHighlightSlugs) set.add(s);
    return set;
  }, [frontierSlugs, pinnedSlugs, highlightedSlug, searchHighlightSlugs]);

  const labels = useMemo(
    () =>
      selectVisibleLabels(transformedPoints, prioritySlugs, {
        left: PAD.left,
        right: innerRight,
        top: PAD.top,
        bottom: innerBottom,
      }),
    [transformedPoints, prioritySlugs, innerRight, innerBottom],
  );

  const quadW = Math.round(innerW * 0.34);
  const quadH = Math.round(innerH * 0.34);
  const quadX = lens === "memory" || lens === "speed" ? innerRight - quadW : PAD.left;
  const quadY = lens === "memory" ? innerBottom - quadH : PAD.top;
  const quadLabel = lens === "memory" ? "Larger ctx · Lower cost" : "Best value";

  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect x={PAD.left} y={PAD.top} width={innerW} height={innerH} />
        </clipPath>
      </defs>

      {/* Subtle best-value quadrant tint (Artificial Analysis pattern) */}
      <g aria-hidden="true" clipPath={`url(#${clipId})`}>
        <rect x={quadX} y={quadY} width={quadW} height={quadH} fill="rgba(16, 163, 127, 0.06)" />
        <text
          x={lens === "memory" || lens === "speed" ? innerRight - 8 : PAD.left + 8}
          y={lens === "memory" ? innerBottom - 10 : PAD.top + 14}
          textAnchor={lens === "memory" || lens === "speed" ? "end" : "start"}
          className="fill-[#34d399]/90 text-[10px] font-medium"
        >
          {quadLabel}
        </text>
      </g>

      {/* Subtle grid + thinned ticks */}
      <g aria-hidden="true">
        {xTicks.map((tick) => {
          const tx = xScaleTransformed(tick);
          if (tx < PAD.left || tx > innerRight) return null;
          return (
            <g key={`x-${tick}`}>
              <line
                x1={tx}
                y1={PAD.top}
                x2={tx}
                y2={innerBottom}
                stroke="var(--line)"
                strokeDasharray="3 3"
              />
              <text
                x={tx}
                y={innerBottom + 18}
                textAnchor="middle"
                className="fill-[var(--mute)] font-mono text-[10px]"
              >
                {config.formatTickX(tick)}
              </text>
            </g>
          );
        })}

        {yTicks.map((tick) => {
          const ty = yScaleTransformed(tick);
          if (ty < PAD.top || ty > innerBottom) return null;
          return (
            <g key={`y-${tick}`}>
              <line
                x1={PAD.left}
                y1={ty}
                x2={innerRight}
                y2={ty}
                stroke="var(--line)"
                strokeDasharray="3 3"
              />
              <text
                x={PAD.left - 8}
                y={ty + 3}
                textAnchor="end"
                className="fill-[var(--mute)] font-mono text-[10px]"
              >
                {config.formatTickY(tick)}
              </text>
            </g>
          );
        })}
      </g>

      {/* Axes */}
      <line x1={PAD.left} y1={innerBottom} x2={innerRight} y2={innerBottom} stroke="var(--line)" />
      <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={innerBottom} stroke="var(--line)" />

      {/* Clipped data layer */}
      <g clipPath={`url(#${clipId})`}>
        {showFrontier && lens === "value" && frontierPathD && (
          <path
            d={frontierPathD}
            fill="none"
            stroke="var(--ink)"
            strokeWidth={1.75}
            strokeDasharray="5 4"
            opacity={0.75}
          />
        )}

        {transformedPoints.map((item) => {
          const isFrontier = frontierSlugs.has(item.point.slug);
          const isPinned = pinnedSlugs.includes(item.point.slug);
          const isHighlighted = highlightedSlug === item.point.slug;
          const isSearchMatch = searchHighlightSlugs.has(item.point.slug);
          const isDominated = dominatedSlugs.has(item.point.slug);
          const dimmed =
            (fadeNonFrontier && showFrontier && lens === "value" && !isFrontier && !isPinned) ||
            (dominatedSlugs.size > 0 && isDominated && !isPinned && !isHighlighted);
          const color = getCompanyDotColor(item.point.companySlug);
          const shape = COMPANY_SHAPES[item.point.companySlug] ?? "circle";
          const radius = isPinned || isHighlighted ? 7.5 : isFrontier ? 6.5 : 5;

          return (
            <g key={item.point.slug} data-testid={`chart-dot-${item.point.slug}`}>
              <circle
                cx={item.sx}
                cy={item.sy}
                r={18}
                fill="transparent"
                onClick={(e) => {
                  if (transformedPoints.length <= 1) {
                    e.stopPropagation();
                    onDotTouchTap(item.point.slug);
                  }
                }}
              />
              {(isPinned || isHighlighted) && (
                <circle
                  cx={item.sx}
                  cy={item.sy}
                  r={11.5}
                  fill="none"
                  stroke="var(--ink)"
                  strokeWidth={isHighlighted ? 2 : 1.5}
                />
              )}
              {isSearchMatch && !isPinned && (
                <circle
                  cx={item.sx}
                  cy={item.sy}
                  r={10}
                  fill="none"
                  stroke={color}
                  strokeWidth={1.5}
                  strokeDasharray="2 2"
                />
              )}
              <MarkerGlyph
                shape={shape}
                cx={item.sx}
                cy={item.sy}
                r={radius}
                fill={color}
                stroke="var(--paper)"
                strokeWidth={1.25}
                opacity={dimmed ? 0.16 : 0.94}
              />
            </g>
          );
        })}

        {/* Collision-avoided labels */}
        {Array.from(labels.entries()).map(([slug, pos]) => {
          const item = pointBySlug.get(slug);
          if (!item) return null;
          return (
            <text
              key={`lbl-${slug}`}
              x={pos.x}
              y={pos.y}
              textAnchor={pos.anchor}
              stroke="var(--surface)"
              strokeWidth={3.5}
              strokeLinejoin="round"
              style={{ paintOrder: "stroke" }}
              className="pointer-events-none fill-[var(--ink)] text-[11px] font-medium"
            >
              {item.point.name}
            </text>
          );
        })}
      </g>
    </>
  );
});

export function ExploreChartSvg({
  points,
  lens,
  pinnedSlugs,
  searchHighlightSlugs,
  highlightedSlug = null,
  showFrontier,
  fadeNonFrontier,
  selectedCompanies = [],
  onToggleCompany,
  onTogglePin,
  onUnpinAll,
}: ChartRendererProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const hoverRingRef = useRef<SVGCircleElement | null>(null);
  const zoomBehaviorRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const rafRef = useRef<number | null>(null);

  const [width, setWidth] = useState(860);
  const [zoomTransform, setZoomTransform] = useState<ZoomTransform>(zoomIdentity);
  const [activePoint, setActivePoint] = useState<ChartPoint | null>(null);
  const [isTouchHint, setIsTouchHint] = useState(false);
  const tappedSlugRef = useRef<string | null>(null);
  const activeSlugRef = useRef<string | null>(null);
  const lastPointerTypeRef = useRef<string>("mouse");

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && entry.contentRect.width > 120) {
        setWidth(Math.round(entry.contentRect.width));
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const baseScales = useMemo(
    () => createChartScales(points, lens, width, CHART_HEIGHT, PAD),
    [points, lens, width],
  );

  const xScaleTransformed = useMemo(
    () => zoomTransform.rescaleX(baseScales.xScale),
    [baseScales.xScale, zoomTransform],
  );
  const yScaleTransformed = useMemo(
    () => zoomTransform.rescaleY(baseScales.yScale),
    [baseScales.yScale, zoomTransform],
  );

  const transformedPoints: PlottedPoint[] = useMemo(() => {
    const config = LENS_CONFIGS[lens];
    const result: PlottedPoint[] = [];
    for (const p of points) {
      const xVal = config.getX(p);
      const yVal = config.getY(p);
      if (xVal === null || yVal === null) continue;
      const baseSx = xScaleTransformed(xVal);
      const jitter = lens === "memory" ? computeMemoryJitterPx(p.slug, width < 480 ? 6 : 10) : 0;
      const sx = Math.max(PAD.left + 4, Math.min(width - PAD.right - 4, baseSx + jitter));
      result.push({
        point: p,
        xVal,
        yVal,
        sx,
        sy: yScaleTransformed(yVal),
      });
    }
    return result;
  }, [points, lens, width, xScaleTransformed, yScaleTransformed]);

  const delaunay = useMemo(() => buildDelaunayIndex(transformedPoints), [transformedPoints]);

  const frontier = useMemo(() => computeValueFrontier(points), [points]);
  const frontierSlugs = useMemo(() => new Set(frontier.map((p) => p.slug)), [frontier]);

  const dominanceTarget = pinnedSlugs.length === 1 ? pinnedSlugs[0]! : null;
  const dominatedSlugs = useMemo(
    () => computeDominatedSlugs(points, dominanceTarget, lens),
    [points, dominanceTarget, lens],
  );

  const frontierPathD = useMemo(() => {
    if (lens !== "value" || frontier.length < 2) return "";
    return frontier
      .map((p, idx) => {
        const sx = xScaleTransformed(p.blendedPerMtok!);
        const sy = yScaleTransformed(p.intelligenceIndex!);
        return `${idx === 0 ? "M" : "L"} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
      })
      .join(" ");
  }, [lens, frontier, xScaleTransformed, yScaleTransformed]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.85, 8])
      .filter((event: Event) => {
        if (event.type.startsWith("touch")) {
          const te = event as TouchEvent;
          return Boolean(te.touches && te.touches.length >= 2);
        }
        const me = event as MouseEvent;
        if (event.type === "wheel") {
          return me.ctrlKey || me.metaKey;
        }
        return !me.ctrlKey && !me.button;
      })
      .on("zoom", (event) => {
        setZoomTransform(event.transform);
      });
    zoomBehaviorRef.current = behavior;
    const sel = select(svgEl);
    sel.call(behavior).on("dblclick.zoom", null);
    return () => {
      sel.on(".zoom", null);
    };
  }, []);

  const positionCardAndRing = useCallback(
    (sx: number, sy: number, visible: boolean) => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        if (hoverRingRef.current) {
          if (visible) {
            hoverRingRef.current.setAttribute("cx", String(sx));
            hoverRingRef.current.setAttribute("cy", String(sy));
            hoverRingRef.current.setAttribute("opacity", "1");
          } else {
            hoverRingRef.current.setAttribute("opacity", "0");
          }
        }
        if (cardRef.current) {
          if (!visible) {
            cardRef.current.style.transform = "translate3d(-9999px, -9999px, 0)";
            return;
          }
          const cardW = Math.min(290, width - 16);
          const cardH = 225;
          if (width < 640) {
            cardRef.current.style.transform = `translate3d(8px, ${CHART_HEIGHT - cardH - 8}px, 0)`;
            return;
          }
          const left = sx + 18 + cardW <= width - 8 ? sx + 18 : Math.max(8, sx - cardW - 18);
          const top = Math.max(8, Math.min(CHART_HEIGHT - cardH - 8, sy - cardH / 2));
          cardRef.current.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        }
      });
    },
    [width],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.pointerType === "touch") return;
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const nearest = findNearestPoint(delaunay, transformedPoints, px, py, 24);
      if (nearest) {
        setIsTouchHint(false);
        positionCardAndRing(nearest.sx, nearest.sy, true);
        if (activeSlugRef.current !== nearest.point.slug) {
          activeSlugRef.current = nearest.point.slug;
          setActivePoint(nearest.point);
        }
      } else {
        positionCardAndRing(0, 0, false);
        if (activeSlugRef.current !== null) {
          activeSlugRef.current = null;
          setActivePoint(null);
        }
      }
    },
    [delaunay, transformedPoints, positionCardAndRing],
  );

  const handlePointerLeave = useCallback(() => {
    positionCardAndRing(0, 0, false);
    activeSlugRef.current = null;
    setActivePoint(null);
  }, [positionCardAndRing]);

  const isCoarsePointer = useCallback(() => {
    if (lastPointerTypeRef.current === "touch") return true;
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches
    );
  }, []);

  const activatePoint = useCallback(
    (match: PlottedPoint) => {
      if (isCoarsePointer()) {
        if (tappedSlugRef.current === match.point.slug) {
          onTogglePin(match.point.slug);
          tappedSlugRef.current = null;
        } else {
          tappedSlugRef.current = match.point.slug;
          setIsTouchHint(true);
          activeSlugRef.current = match.point.slug;
          setActivePoint(match.point);
          positionCardAndRing(match.sx, match.sy, true);
        }
        return;
      }

      onTogglePin(match.point.slug);
    },
    [isCoarsePointer, onTogglePin, positionCardAndRing],
  );

  const handleDotTouchTap = useCallback(
    (slug: string) => {
      const match = transformedPoints.find((p) => p.point.slug === slug);
      if (!match) return;
      activatePoint(match);
    },
    [activatePoint, transformedPoints],
  );

  const handleSvgClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const nearest = findNearestPoint(delaunay, transformedPoints, px, py, 24);
      if (!nearest) {
        if (isCoarsePointer()) {
          tappedSlugRef.current = null;
          setIsTouchHint(false);
          activeSlugRef.current = null;
          setActivePoint(null);
          positionCardAndRing(0, 0, false);
        }
        return;
      }

      activatePoint(nearest);
    },
    [activatePoint, delaunay, isCoarsePointer, positionCardAndRing, transformedPoints],
  );

  const handleZoomBy = (factor: number) => {
    const svgEl = svgRef.current;
    const behavior = zoomBehaviorRef.current;
    if (!svgEl || !behavior) return;
    behavior.scaleBy(select(svgEl), factor);
  };

  const handleResetZoom = () => {
    const svgEl = svgRef.current;
    const behavior = zoomBehaviorRef.current;
    if (!svgEl || !behavior) return;
    behavior.transform(select(svgEl), zoomIdentity);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown"
    ) {
      e.preventDefault();
      const next = findNearestNeighborInDirection(transformedPoints, activeSlugRef.current, e.key);
      if (next) {
        activeSlugRef.current = next.point.slug;
        setActivePoint(next.point);
        setIsTouchHint(false);
        positionCardAndRing(next.sx, next.sy, true);
      }
      return;
    }

    if (e.key === "Enter" && activeSlugRef.current) {
      e.preventDefault();
      onTogglePin(activeSlugRef.current);
      return;
    }

    if (e.key === "Escape") {
      if (pinnedSlugs.length > 0) {
        onUnpinAll();
      } else {
        activeSlugRef.current = null;
        setActivePoint(null);
        positionCardAndRing(0, 0, false);
      }
    }
  };

  const config = LENS_CONFIGS[lens];
  const dynamicXTicks = useMemo(() => {
    const raw =
      lens === "memory"
        ? [64_000, 128_000, 200_000, 256_000, 512_000, 1_000_000, 2_000_000]
        : config.isLogX
          ? [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50]
          : xScaleTransformed.ticks(6);
    const thinned = thinTicksByPixelGap(raw, xScaleTransformed, width < 480 ? 54 : 46);
    return thinned.length >= 2 ? thinned : baseScales.xTicks;
  }, [lens, config.isLogX, xScaleTransformed, baseScales.xTicks, width]);

  const dynamicYTicks = useMemo(() => {
    const raw = config.isLogY
      ? [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50]
      : yScaleTransformed.ticks(5);
    const thinned = thinTicksByPixelGap(raw, yScaleTransformed, width < 480 ? 44 : 38);
    return thinned.length >= 2 ? thinned : baseScales.yTicks;
  }, [config.isLogY, yScaleTransformed, baseScales.yTicks, width]);

  const firstPoint = points[0];
  const yPillLabel = config.yLabel
    ? `${config.yLabel} (${config.yUnit})`
    : firstPoint?.intelligenceIndexName && firstPoint.intelligenceIndexName !== "Not measured"
      ? firstPoint.intelligenceIndexName.replace(/^Artificial Analysis\s+/i, "")
      : "Intelligence Index";
  const xPillLabel = `${config.xLabel} · ${config.xUnit}`;

  const legendLabs = useMemo(() => {
    const map = new Map<CompanySlug, { slug: CompanySlug; name: string; count: number }>();
    for (const p of points) {
      const existing = map.get(p.companySlug);
      if (existing) existing.count += 1;
      else map.set(p.companySlug, { slug: p.companySlug, name: p.companyName, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [points]);

  const measuredRangeLabel = useMemo(() => {
    const dates = points
      .map((p) => p.measuredAt)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    if (dates.length === 0) return "";
    const first = dates[0]!;
    const last = dates[dates.length - 1]!;
    return first === last ? first : `${first}–${last}`;
  }, [points]);

  const isZoomed = Math.abs(zoomTransform.k - 1) > 0.05;

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        tabIndex={0}
        role="application"
        aria-label="Interactive AI model scatter chart. Use arrow keys to move between models, Enter to pin, Escape to unpin."
        onKeyDown={handleKeyDown}
        data-testid="explore-chart-container"
        className="relative select-none rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
      >
        {/* Axis pills & zoom controls stacked cleanly above SVG (zero mobile overlap) */}
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md border border-[var(--line)] bg-[var(--paper)]/90 px-2 py-0.5 text-[10px] font-medium text-[var(--mute)]">
              Y: {yPillLabel}
            </span>
            <span className="rounded-md border border-[var(--line)] bg-[var(--paper)]/90 px-2 py-0.5 text-[10px] font-medium text-[var(--mute)]">
              X: {xPillLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--paper)]/90 p-0.5 text-xs">
            {isZoomed && (
              <span className="px-1.5 font-mono text-[10px] text-[var(--mute)]">
                {zoomTransform.k.toFixed(1)}×
              </span>
            )}
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => handleZoomBy(1.35)}
              className="inline-flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center rounded text-sm text-[var(--ink)] hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ink)]"
            >
              +
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => handleZoomBy(0.75)}
              className="inline-flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center rounded text-sm text-[var(--ink)] hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ink)]"
            >
              −
            </button>
            <button
              type="button"
              aria-label="Reset zoom"
              onClick={handleResetZoom}
              className="inline-flex h-9 min-h-[36px] items-center rounded px-2.5 text-[11px] text-[var(--mute)] hover:bg-[var(--surface)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ink)]"
            >
              Reset
            </button>
          </div>
        </div>

        <svg
          ref={svgRef}
          width={width}
          height={CHART_HEIGHT}
          viewBox={`0 0 ${width} ${CHART_HEIGHT}`}
          onPointerDown={(e) => {
            lastPointerTypeRef.current = e.pointerType;
          }}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onClick={handleSvgClick}
          onDoubleClick={handleResetZoom}
          data-testid="explore-chart-svg"
          className="block w-full cursor-crosshair touch-pan-y"
        >
          <StaticPlotLayer
            width={width}
            height={CHART_HEIGHT}
            lens={lens}
            transformedPoints={transformedPoints}
            frontierSlugs={frontierSlugs}
            dominatedSlugs={dominatedSlugs}
            frontierPathD={frontierPathD}
            showFrontier={showFrontier}
            fadeNonFrontier={fadeNonFrontier}
            pinnedSlugs={pinnedSlugs}
            highlightedSlug={highlightedSlug}
            searchHighlightSlugs={searchHighlightSlugs}
            xTicks={dynamicXTicks}
            yTicks={dynamicYTicks}
            xScaleTransformed={xScaleTransformed}
            yScaleTransformed={yScaleTransformed}
            onDotTouchTap={handleDotTouchTap}
          />

          <circle
            ref={hoverRingRef}
            cx={0}
            cy={0}
            r={12}
            fill="none"
            stroke="var(--ink)"
            strokeWidth={1.75}
            opacity={0}
            className="pointer-events-none"
          />
        </svg>

        <ExplorePeekCard
          cardRef={cardRef}
          point={activePoint}
          isPinned={activePoint ? pinnedSlugs.includes(activePoint.slug) : false}
          isTouchHint={isTouchHint}
        />
      </div>

      {/* Clickable compact lab legend + concise caption */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[var(--mute)]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {legendLabs.slice(0, 12).map((lab) => {
            const active = selectedCompanies.includes(lab.slug);
            return (
              <button
                key={lab.slug}
                type="button"
                onClick={() => onToggleCompany?.(lab.slug)}
                className={`inline-flex items-center gap-1.5 transition-opacity hover:text-[var(--ink)] ${
                  selectedCompanies.length > 0 && !active ? "opacity-40" : "opacity-100"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: getCompanyDotColor(lab.slug) }}
                />
                <span>{lab.name}</span>
              </button>
            );
          })}
          {legendLabs.length > 12 && (
            <span className="text-[10px]">+{legendLabs.length - 12} more</span>
          )}
        </div>
        <span className="shrink-0 text-[10px]">
          {dominanceTarget
            ? "Dimmed dots are strictly worse than your pinned model"
            : lens === "memory"
              ? "Dots slightly jittered horizontally inside discrete context tiers"
              : measuredRangeLabel
                ? `Data ${measuredRangeLabel}`
                : ""}
        </span>
      </div>
    </div>
  );
}
