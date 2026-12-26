"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TermHint } from "@/components/TermHint";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import type { CompanyItem, CompanySlug, ModelItem } from "@/lib/data/types";
import {
  clearExploreFilters,
  filterChartPoints,
  parseFilterStateFromSearchParams,
  serializeFilterStateToSearchParams,
  type ExploreFilterState,
} from "@/lib/filters";
import { computeBlendedPrice } from "@/lib/pricing";
import {
  getExcludedBreakdown,
  getPlottablePoints,
  LENS_CONFIGS,
  type ExploreLens,
} from "./chart-math";
import { ExploreChartSvg } from "./ExploreChartSvg";
import { ExploreFilterBar } from "./ExploreFilterBar";
import { ExploreInsights } from "./ExploreInsights";
import { ExploreShelf } from "./ExploreShelf";
import { ExploreSummaryKpis } from "./ExploreSummaryKpis";
import { ExploreTable } from "./ExploreTable";

interface ExploreViewProps {
  companies: CompanyItem[];
  models?: ModelItem[];
  filterState?: ExploreFilterState;
  onFilterStateChange?: (next: ExploreFilterState) => void;
  initialPoints?: ChartPoint[];
  isLoading?: boolean;
  errorMessage?: string | null;
  onBackToList?: () => void;
}

export function ExploreView({
  companies,
  models,
  filterState,
  onFilterStateChange,
  initialPoints,
  isLoading = false,
  errorMessage = null,
  onBackToList,
}: ExploreViewProps) {
  const allPoints = useMemo(() => {
    if (initialPoints) return initialPoints;
    if (!models || models.length === 0) return [];

    return models.map((m): ChartPoint => {
      const blended = computeBlendedPrice(m.inputPerMtok, m.outputPerMtok);
      return {
        slug: m.slug,
        externalSlug: m.slug,
        name: m.name,
        companySlug: m.companySlug,
        companyName: m.companyName,
        inputPerMtok: m.inputPerMtok,
        outputPerMtok: m.outputPerMtok,
        blendedPerMtok: blended !== null ? Number(blended.toFixed(4)) : null,
        intelligenceIndex: m.intelligenceIndex ?? null,
        intelligenceIndexName: m.intelligenceIndexName ?? "Not measured",
        intelligenceIndexVersion: m.intelligenceIndexVersion ?? "—",
        highestEffortVariant: m.intelligenceIndexVariant ?? "—",
        speedTokensPerSec: m.speedTokensPerSec ?? null,
        contextTokens: m.contextTokens,
        benchmarkCostUsd: null,
        openWeights: m.openWeights,
        modalitiesIn: m.modalitiesIn,
        releasedAt: m.releasedAt,
        measuredAt: m.intelligenceIndexDate ?? m.priceCheckedAt ?? "—",
        bestFor: m.bestFor || m.description || m.companyName,
        sourceUrl: m.priceSourceUrl || "https://checkmodels.dev",
      };
    });
  }, [initialPoints, models]);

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

  const hasAnyScores = useMemo(
    () => allPoints.some((p) => p.intelligenceIndex !== null),
    [allPoints],
  );
  const hasAnySpeed = useMemo(
    () => allPoints.some((p) => p.speedTokensPerSec !== null),
    [allPoints],
  );

  const [lens, setLens] = useState<ExploreLens>(() =>
    getPlottablePoints(allPoints, "value").plotted.length >= 5 ? "value" : "memory",
  );
  const [showFrontier, setShowFrontier] = useState(true);
  const [fadeNonFrontier, setFadeNonFrontier] = useState(false);
  const [pinnedSlugs, setPinnedSlugs] = useState<string[]>([]);
  const [highlightedSlug, setHighlightedSlug] = useState<string | null>(null);

  const filteredPoints = useMemo(
    () => filterChartPoints(allPoints, activeFilters),
    [allPoints, activeFilters],
  );

  const hasBenchmarkCost = useMemo(
    () => filteredPoints.some((p) => p.benchmarkCostUsd !== null),
    [filteredPoints],
  );

  const availableLenses = useMemo(() => {
    const base: ExploreLens[] = ["memory"];
    if (hasAnyScores) base.unshift("value");
    if (hasAnyScores && hasAnySpeed) base.splice(1, 0, "speed");
    if (hasBenchmarkCost) base.push("benchmark_cost");
    return base;
  }, [hasAnyScores, hasAnySpeed, hasBenchmarkCost]);

  const effectiveLens: ExploreLens = availableLenses.includes(lens)
    ? lens
    : (availableLenses[0] ?? "memory");

  const { plotted } = useMemo(
    () => getPlottablePoints(filteredPoints, effectiveLens),
    [filteredPoints, effectiveLens],
  );

  const excluded = useMemo(
    () => getExcludedBreakdown(filteredPoints, effectiveLens),
    [filteredPoints, effectiveLens],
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

  const toggleCompany = useCallback(
    (slug: CompanySlug) => {
      const exists = activeFilters.companies.includes(slug);
      updateFilters({
        ...activeFilters,
        companies: exists
          ? activeFilters.companies.filter((c) => c !== slug)
          : [...activeFilters.companies, slug],
      });
    },
    [activeFilters, updateFilters],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && pinnedSlugs.length > 0) {
        const tag = document.activeElement?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        setPinnedSlugs([]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pinnedSlugs.length]);

  const excludedSummaryParts: string[] = [];
  if (excluded.missingScore > 0) excludedSummaryParts.push(`${excluded.missingScore} no score`);
  if (excluded.missingSpeed > 0) excludedSummaryParts.push(`${excluded.missingSpeed} no speed`);
  if (excluded.missingPrice > 0) excludedSummaryParts.push(`${excluded.missingPrice} no price`);
  if (excluded.freeZeroPrice > 0) excludedSummaryParts.push(`${excluded.freeZeroPrice} free ($0)`);
  if (excluded.missingContext > 0)
    excludedSummaryParts.push(`${excluded.missingContext} no context`);

  return (
    <section className="mx-auto max-w-6xl space-y-4 px-3 py-5 pb-24 sm:px-6 sm:py-6 sm:pb-24">
      {/* Compact header + lens controls */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {onBackToList && (
            <button
              type="button"
              onClick={onBackToList}
              className="mb-1 text-xs text-[var(--mute)] transition-colors hover:text-[var(--ink)]"
            >
              ← Back to Model list
            </button>
          )}
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Model Analytics
          </h1>
          <p className="mt-0.5 text-xs text-[var(--mute)] sm:text-sm">
            Compare pricing
            <TermHint termId="blended-price" />, context window
            <TermHint termId="context-window" />
            {hasAnyScores && (
              <>
                , and scores
                <TermHint termId="intelligence-index" />
              </>
            )}
            . Click any dot to pin up to 3 models.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {availableLenses.length > 1 && (
            <div
              role="group"
              aria-label="Chart lens"
              className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5"
            >
              {availableLenses.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={effectiveLens === id}
                  onClick={() => setLens(id)}
                  className={`rounded-full px-3 py-1.5 transition-colors ${
                    effectiveLens === id
                      ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                      : "text-[var(--mute)] hover:text-[var(--ink)]"
                  }`}
                >
                  {LENS_CONFIGS[id].label}
                </button>
              ))}
            </div>
          )}

          {effectiveLens === "value" && (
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
              <span className="inline-flex items-center">
                Focus frontier
                <TermHint termId="value-frontier" />
              </span>
            </label>
          )}
        </div>
      </div>

      {/* Compact single-row filter bar + presets */}
      <ExploreFilterBar
        companies={companies}
        allPoints={allPoints}
        state={activeFilters}
        shownCount={filteredPoints.length}
        totalCount={allPoints.length}
        hasAnyScores={hasAnyScores}
        pinnedSlugs={pinnedSlugs}
        onTogglePin={togglePin}
        onChange={updateFilters}
        onClear={() => updateFilters(clearExploreFilters())}
      />

      {/* 4-card KPI strip */}
      <ExploreSummaryKpis
        points={filteredPoints}
        totalCount={allPoints.length}
        onSelectModel={togglePin}
      />

      {/* Loading / Error / Empty / Chart */}
      {isLoading ? (
        <div
          role="status"
          className="flex h-[400px] items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--mute)]"
        >
          Loading model chart data…
        </div>
      ) : errorMessage ? (
        <div
          role="alert"
          className="flex h-[220px] flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink)]"
        >
          <p className="font-medium">Could not load Analytics data</p>
          <p className="text-xs text-[var(--mute)]">{errorMessage}</p>
        </div>
      ) : filteredPoints.length === 0 ? (
        <div className="flex h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-center">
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
      ) : effectiveLens === "value" && plotted.length < 5 ? (
        <div className="flex h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-center">
          <p className="text-sm text-[var(--mute)]">
            Only {plotted.length} scored model{plotted.length === 1 ? "" : "s"} match the current
            filters.
          </p>
          <div className="flex items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => setLens("memory")}
              className="text-[var(--ink)] underline underline-offset-4"
            >
              Switch to Memory lens
            </button>
            <button
              type="button"
              onClick={() => updateFilters(clearExploreFilters())}
              className="text-[var(--mute)] underline underline-offset-4 hover:text-[var(--ink)]"
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : (
        <ExploreChartSvg
          points={plotted}
          lens={effectiveLens}
          pinnedSlugs={pinnedSlugs}
          searchHighlightSlugs={searchHighlightSlugs}
          highlightedSlug={highlightedSlug}
          showFrontier={showFrontier}
          fadeNonFrontier={fadeNonFrontier}
          selectedCompanies={activeFilters.companies}
          onToggleCompany={toggleCompany}
          onTogglePin={togglePin}
          onUnpinAll={() => setPinnedSlugs([])}
        />
      )}

      {/* Honest 1-line excluded summary linking down to the table */}
      {excluded.total > 0 && filteredPoints.length > 0 && (
        <div
          data-testid="explore-no-score-strip"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)]/60 px-3.5 py-2 text-xs text-[var(--mute)]"
        >
          <span>
            <strong className="font-medium text-[var(--ink)]">{excluded.total}</strong>{" "}
            {excluded.total === 1 ? "model" : "models"} hidden from chart (
            {excludedSummaryParts.join(" · ")})
          </span>
          <a
            href="#explore-table-section"
            className="shrink-0 font-medium text-[var(--ink)] underline underline-offset-4 hover:opacity-80"
          >
            View all in table ↓
          </a>
        </div>
      )}

      {/* Pinned compare shelf */}
      <ExploreShelf
        pinned={pinnedPoints}
        onUnpin={togglePin}
        onClearAll={() => setPinnedSlugs([])}
      />

      {/* Side-by-side Insights: Cost ranked + Lab coverage */}
      {filteredPoints.length > 0 && (
        <ExploreInsights
          points={filteredPoints}
          pinnedSlugs={pinnedSlugs}
          selectedCompanies={activeFilters.companies}
          onTogglePin={togglePin}
          onToggleCompany={toggleCompany}
        />
      )}

      {/* Synced sortable table (always visible below insights, never mutually exclusive!) */}
      {filteredPoints.length > 0 && (
        <ExploreTable
          points={filteredPoints}
          pinnedSlugs={pinnedSlugs}
          onTogglePin={togglePin}
          onHoverSlug={setHighlightedSlug}
        />
      )}
    </section>
  );
}
