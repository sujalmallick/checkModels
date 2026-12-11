"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { CompanyItem, CompanySlug, ModelItem, UsePickerPreset } from "@/lib/data/types";
import {
  applySearchQueryToFilterState,
  parseFilterStateFromSearchParams,
  serializeFilterStateToSearchParams,
  type ExploreFilterState,
} from "@/lib/filters";
import { parseQuery } from "@/lib/query";
import { MiniSearchProvider } from "@/lib/search";
import { Logo } from "@/components/Logo";
import { Footer } from "@/components/Footer";
import { SearchBox } from "@/components/SearchBox";
import { ModelDetailDrawer } from "@/components/ModelDetailDrawer";
import { CompareModal } from "@/components/CompareModal";
import { OrbitView } from "@/views/orbit/OrbitView";
import { ListView } from "@/views/list/ListView";

const ExploreView = dynamic(
  () => import("@/views/explore/ExploreView").then((m) => m.ExploreView),
  {
    loading: () => (
      <div className="mx-auto max-w-6xl px-4 py-12 text-sm text-[var(--mute)] sm:px-6">
        Loading Explore chart&hellip;
      </div>
    ),
  },
);

type ViewMode = "orbit" | "list" | "explore";

interface CheckModelsAppProps {
  companies: CompanyItem[];
  models: ModelItem[];
  presets: UsePickerPreset[];
  lastUpdatedLabel: string;
}

export function CheckModelsApp({
  companies,
  models,
  presets,
  lastUpdatedLabel,
}: CheckModelsAppProps) {
  const searchParams = useSearchParams();

  const [view, setView] = useState<ViewMode>(() => {
    const v = searchParams.get("view");
    return v === "orbit" || v === "list" || v === "explore" ? v : "orbit";
  });
  const [activeCompany, setActiveCompany] = useState<CompanySlug>(() => {
    const c = searchParams.get("company") as CompanySlug | null;
    return c && companies.some((comp) => comp.slug === c) ? c : (companies[0]?.slug ?? "anthropic");
  });
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("q") ?? "");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(() => {
    const m = searchParams.get("model");
    return m && models.some((mod) => mod.slug === m) ? m : null;
  });
  const [compareSlugs, setCompareSlugs] = useState<string[]>(() => {
    const cmp = searchParams.get("compare");
    if (!cmp) return [];
    return cmp
      .split(",")
      .filter((slug) => models.some((mod) => mod.slug === slug))
      .slice(0, 3);
  });
  const [compareOpen, setCompareOpen] = useState(false);
  const [nerdStats, setNerdStats] = useState(false);
  const [exploreFilters, setExploreFilters] = useState<ExploreFilterState>(() =>
    parseFilterStateFromSearchParams(searchParams),
  );

  const handleSearchChange = useCallback((nextQuery: string) => {
    setSearchQuery(nextQuery);
    setExploreFilters((prev) => applySearchQueryToFilterState(prev, nextQuery));
  }, []);

  const handleExploreFiltersChange = useCallback((next: ExploreFilterState) => {
    setExploreFilters(next);
    setSearchQuery(next.search);
  }, []);

  // Sync URL state
  useEffect(() => {
    let params = new URLSearchParams();
    if (view !== "orbit") params.set("view", view);
    if (view === "list" && activeCompany !== "anthropic") params.set("company", activeCompany);
    if (view === "explore") {
      params = serializeFilterStateToSearchParams(exploreFilters, params);
    } else if (searchQuery.trim()) {
      params.set("q", searchQuery.trim());
    }
    if (selectedSlug) params.set("model", selectedSlug);
    if (compareSlugs.length > 0) params.set("compare", compareSlugs.join(","));
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [view, activeCompany, searchQuery, selectedSlug, compareSlugs, exploreFilters]);

  // Keyboard shortcut 'C' to open compare modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.key === "c" || e.key === "C") &&
        !e.metaKey &&
        !e.ctrlKey &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        if (compareSlugs.length > 0) {
          e.preventDefault();
          setCompareOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compareSlugs.length]);

  const searchProvider = useMemo(
    () =>
      new MiniSearchProvider(
        models.map((m) => ({
          slug: m.slug,
          name: m.name,
          apiId: m.apiId ?? "",
          companyName: m.companyName,
          companySlug: m.companySlug,
          bestFor: m.bestFor,
          family: m.family,
        })),
      ),
    [models],
  );

  const parsedQuery = useMemo(() => parseQuery(searchQuery), [searchQuery]);

  const filteredModels = useMemo(() => {
    let result = models;

    if (parsedQuery.openWeights === true) {
      result = result.filter((m) => m.openWeights);
    }
    if (parsedQuery.maxOutputPrice !== null) {
      const cap = parsedQuery.maxOutputPrice;
      result = result.filter((m) => m.outputPerMtok !== null && m.outputPerMtok <= cap);
    }
    if (parsedQuery.minContextTokens !== null) {
      const minCtx = parsedQuery.minContextTokens;
      result = result.filter((m) => m.contextTokens !== null && m.contextTokens >= minCtx);
    }
    if (parsedQuery.modality !== null) {
      const mod = parsedQuery.modality;
      result = result.filter((m) => m.modalitiesIn.includes(mod));
    }
    if (parsedQuery.textTerms) {
      const hits = searchProvider.search(parsedQuery.textTerms);
      const hitOrder = new Map(hits.map((h, i) => [h.slug, i]));
      result = result
        .filter((m) => hitOrder.has(m.slug))
        .sort((a, b) => (hitOrder.get(a.slug) ?? 999) - (hitOrder.get(b.slug) ?? 999));
    }

    return result;
  }, [models, parsedQuery, searchProvider]);

  const toggleCompare = useCallback((slug: string) => {
    setCompareSlugs((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= 3) return prev;
      return [...prev, slug];
    });
  }, []);

  const selectedModel = useMemo(
    () => models.find((m) => m.slug === selectedSlug) ?? null,
    [models, selectedSlug],
  );

  const comparedModels = useMemo(
    () => models.filter((m) => compareSlugs.includes(m.slug)),
    [models, compareSlugs],
  );

  const orbitModels = useMemo(() => filteredModels.slice(0, 12), [filteredModels]);

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--paper)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Left: checkModels Logo & subtle count */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setView("orbit")}
              className="text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
            >
              <Logo />
            </button>
            <span className="hidden border-l border-[var(--line)] pl-4 text-xs text-[var(--mute)] xl:inline-block">
              {filteredModels.length === models.length
                ? `${models.length} models · ${companies.length} labs`
                : `${filteredModels.length} of ${models.length} models`}
            </span>
          </div>

          {/* Center: Search */}
          <div className="order-last w-full sm:order-none sm:w-auto sm:flex-1 sm:max-w-[360px]">
            <SearchBox
              value={searchQuery}
              onChange={handleSearchChange}
              parsedQuery={parsedQuery}
              suggestions={filteredModels}
              onSelectModel={(slug) => setSelectedSlug(slug)}
            />
          </div>

          {/* Right: View switcher + Compare Tray */}
          <div className="flex items-center gap-2">
            <nav
              aria-label="View mode"
              className="inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5 text-xs"
            >
              {(["orbit", "list", "explore"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setView(mode)}
                  className={`rounded-full px-3 py-1.5 capitalize transition-colors ${
                    view === mode
                      ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                      : "text-[var(--mute)] hover:text-[var(--ink)]"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </nav>

            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                compareSlugs.length > 0
                  ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]"
              }`}
            >
              Compare ({compareSlugs.length}/3)
            </button>
          </div>
        </div>
      </header>

      {/* Active View Plugin */}
      <main className="flex-1">
        {view === "orbit" && (
          <OrbitView
            models={orbitModels}
            allModelsCount={models.length}
            onSelectModel={(slug) => setSelectedSlug(slug)}
            onSwitchToList={() => setView("list")}
          />
        )}

        {view === "list" && (
          <ListView
            companies={companies}
            models={filteredModels}
            allModelsCount={models.length}
            activeCompany={activeCompany}
            searchQuery={searchQuery}
            nerdStats={nerdStats}
            compareSlugs={compareSlugs}
            presets={presets}
            onSelectCompany={setActiveCompany}
            onSelectPreset={(q) => setSearchQuery(q)}
            onToggleNerd={() => setNerdStats((prev) => !prev)}
            onSelectModel={(slug) => setSelectedSlug(slug)}
            onToggleCompare={toggleCompare}
          />
        )}

        {view === "explore" && (
          <ExploreView
            companies={companies}
            filterState={exploreFilters}
            onFilterStateChange={handleExploreFiltersChange}
          />
        )}
      </main>

      <Footer
        companies={companies}
        modelsCount={models.length}
        lastUpdatedLabel={lastUpdatedLabel}
        onSelectView={setView}
        onSelectCompany={setActiveCompany}
      />

      {/* Detail Drawer */}
      <ModelDetailDrawer
        model={selectedModel}
        isCompared={selectedModel ? compareSlugs.includes(selectedModel.slug) : false}
        canAddCompare={compareSlugs.length < 3}
        onClose={() => setSelectedSlug(null)}
        onToggleCompare={toggleCompare}
      />

      {/* Compare Modal */}
      <CompareModal
        open={compareOpen}
        models={comparedModels}
        onClose={() => setCompareOpen(false)}
        onRemove={(slug) => setCompareSlugs((prev) => prev.filter((s) => s !== slug))}
      />
    </div>
  );
}
