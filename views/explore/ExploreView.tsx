"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getExploreFixturePoints, type ChartPoint } from "@/lib/data/explore-fixture";
import type { CompanyItem } from "@/lib/data/types";
import {
  clearExploreFilters,
  filterChartPoints,
  parseFilterStateFromSearchParams,
  serializeFilterStateToSearchParams,
  type ExploreFilterState,
} from "@/lib/filters";
import {
  getPlottablePoints,
  LENS_CONFIGS,
  selectRendererMode,
  type ExploreLens,
} from "./chart-math";
import { ExploreChartSvg } from "./ExploreChartSvg";
import { ExploreFilterBar } from "./ExploreFilterBar";
import { ExploreShelf } from "./ExploreShelf";
import { ExploreTable } from "./ExploreTable";

interface ExploreViewProps {
  companies: CompanyItem[];
  filterState?: ExploreFilterState;
  onFilterStateChange?: (next: ExploreFilterState) => void;
  initialPoints?: ChartPoint[];
  isLoading?: boolean;
  errorMessage?: string | null;
  onBackToOrbit?: () => void;
}

export function ExploreView({
  companies,
  filterState,
  onFilterStateChange,
  initialPoints,
  isLoading = false,
  errorMessage = null,
  onBackToOrbit,
}: ExploreViewProps) {
  const allPoints = useMemo(() => initialPoints ?? getExploreFixturePoints(), [initialPoints]);

  const [internalFilterState, setInternalFilterState] = useState<ExploreFilterState>(() => {
    if (filterState) return filterState;
    if (typeof window !== "undefined") {
      return parseFilterStateFromSearchParams(new URLSearchParams(window.location.search));
    }
    return clearExploreFilters();
  });

  const activeFilters = filterState ?? internalFilterState;

  const updateFilters = useCallback(
    (next: ExploreFilterState) => {
      if (onFilterStateChange) {
        onFilterStateChange(next);
      } else {
        setInternalFilterState(next);
        if (typeof window !== "undefined") {
          const params = serializeFilterStateToSearchParams(
            next,
            new URLSearchParams(window.location.search),
          );
          const qs = params.toString();
          const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
          window.history.replaceState(null, "", url);
        }
      }
    },
    [onFilterStateChange],
  );

  const [lens, setLens] = useState<ExploreLens>("value");
  const [showFrontier, setShowFrontier] = useState(true);
  const [fadeNonFrontier, setFadeNonFrontier] = useState(false);
  const [viewAsTable, setViewAsTable] = useState(false);
  const [pinnedSlugs, setPinnedSlugs] = useState<string[]>([]);

  const filteredPoints = useMemo(
    () => filterChartPoints(allPoints, activeFilters),
    [allPoints, activeFilters],
  );

  const hasBenchmarkCost = useMemo(
    () => filteredPoints.some((p) => p.benchmarkCostUsd !== null),
    [filteredPoints],
  );

  const availableLenses = useMemo(() => {
    const base: ExploreLens[] = ["value", "speed", "memory"];
    if (hasBenchmarkCost) base.push("benchmark_cost");
    return base;
  }, [hasBenchmarkCost]);

  const { plotted, noScore } = useMemo(
    () => getPlottablePoints(filteredPoints, lens),
    [filteredPoints, lens],
  );

  const searchHighlightSlugs = useMemo(() => {
    if (!activeFilters.search.trim()) return new Set<string>();
    return new Set(plotted.map((p) => p.slug));
  }, [activeFilters.search, plotted]);

  const pinnedPoints = useMemo(
    () => allPoints.filter((p) => pinnedSlugs.includes(p.slug)),
    [allPoints, pinnedSlugs],
  );

  const togglePin = useCallback((slug: string) => {
    setPinnedSlugs((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= 3) return prev;
      return [...prev, slug];
    });
  }, []);

  // Global Esc unpins when shelf has items
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pinnedSlugs.length > 0) {
        setPinnedSlugs([]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pinnedSlugs.length]);

  const rendererMode = selectRendererMode(plotted.length);

  return (
    <section className="mx-auto max-w-6xl space-y-5 px-3 py-6 sm:px-6 sm:py-8">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {onBackToOrbit && (
            <button
              type="button"
              onClick={onBackToOrbit}
              className="mb-2 text-xs text-[var(--mute)] transition-colors hover:text-[var(--ink)]"
            >
              &larr; Back to Orbit
            </button>
          )}
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Explore Models
          </h1>
          <p className="mt-1 text-sm text-[var(--mute)]">
            Compare Intelligence Index against blended price, speed, and context. Click any dot to
            pin up to 3 models.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Lens selector */}
          <div
            role="group"
            aria-label="Chart lens"
            className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5"
          >
            {availableLenses.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={lens === id}
                onClick={() => setLens(id)}
                className={`rounded-full px-3 py-1.5 transition-colors ${
                  lens === id
                    ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                {LENS_CONFIGS[id].label}
              </button>
            ))}
          </div>

          {lens === "value" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[var(--ink)]">
              <input
                type="checkbox"
                checked={fadeNonFrontier}
                onChange={(e) => {
                  setShowFrontier(true);
                  setFadeNonFrontier(e.target.checked);
                }}
                className="h-3.5 w-3.5 accent-[var(--ink)]"
              />
              <span>Focus frontier</span>
            </label>
          )}

          <button
            type="button"
            aria-pressed={viewAsTable}
            onClick={() => setViewAsTable((prev) => !prev)}
            className={`rounded-full border px-3 py-1.5 font-medium transition-colors ${
              viewAsTable
                ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]"
            }`}
          >
            {viewAsTable ? "View as chart" : "View as table"}
          </button>
        </div>
      </div>

      {/* Filter Bar (Explore only) */}
      <ExploreFilterBar
        companies={companies}
        state={activeFilters}
        shownCount={filteredPoints.length}
        totalCount={allPoints.length}
        onChange={updateFilters}
        onClear={() => updateFilters(clearExploreFilters())}
      />

      {/* Loading / Error / Empty / Chart or Table */}
      {isLoading ? (
        <div
          role="status"
          className="flex h-[460px] items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--mute)]"
        >
          Loading model chart data&hellip;
        </div>
      ) : errorMessage ? (
        <div
          role="alert"
          className="flex h-[240px] flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink)]"
        >
          <p className="font-medium">Could not load Explore data</p>
          <p className="text-xs text-[var(--mute)]">{errorMessage}</p>
        </div>
      ) : filteredPoints.length === 0 ? (
        <div className="flex h-[240px] flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-center">
          <p className="text-sm font-medium text-[var(--ink)]">
            No models match the current filters.
          </p>
          <button
            type="button"
            onClick={() => updateFilters(clearExploreFilters())}
            className="text-xs text-[var(--ink)] underline underline-offset-4"
          >
            Clear all filters
          </button>
        </div>
      ) : viewAsTable ? (
        <ExploreTable points={filteredPoints} pinnedSlugs={pinnedSlugs} onTogglePin={togglePin} />
      ) : (
        <>
          {rendererMode === "canvas" ? (
            <ExploreChartSvg
              points={plotted}
              lens={lens}
              pinnedSlugs={pinnedSlugs}
              searchHighlightSlugs={searchHighlightSlugs}
              showFrontier={showFrontier}
              fadeNonFrontier={fadeNonFrontier}
              onTogglePin={togglePin}
              onUnpinAll={() => setPinnedSlugs([])}
            />
          ) : (
            <ExploreChartSvg
              points={plotted}
              lens={lens}
              pinnedSlugs={pinnedSlugs}
              searchHighlightSlugs={searchHighlightSlugs}
              showFrontier={showFrontier}
              fadeNonFrontier={fadeNonFrontier}
              onTogglePin={togglePin}
              onUnpinAll={() => setPinnedSlugs([])}
            />
          )}
        </>
      )}

      {/* Pinned compare shelf */}
      <ExploreShelf
        pinned={pinnedPoints}
        onUnpin={togglePin}
        onClearAll={() => setPinnedSlugs([])}
      />

      {/* No score strip (plain text) */}
      {noScore.length > 0 && (
        <p data-testid="explore-no-score-strip" className="text-xs text-[var(--mute)]">
          No Intelligence Index score:{" "}
          {noScore.map((m) => `${m.name} (${m.companyName})`).join(" · ")}
        </p>
      )}
    </section>
  );
}
