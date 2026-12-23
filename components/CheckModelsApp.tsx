"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CompanyItem, CompanySlug, ModelItem, UsePickerPreset } from "@/lib/data/types";
import {
  applySearchQueryToFilterState,
  clearExploreFilters,
  parseFilterStateFromSearchParams,
  serializeFilterStateToSearchParams,
  type ExploreFilterState,
} from "@/lib/filters";
import { formatStarCount, GITHUB_REPO_URL } from "@/lib/github/stars";
import { pickOrbitModels } from "@/lib/orbit";
import { parseQuery } from "@/lib/query";
import { filterAndSortModels } from "@/lib/query/filter-models";
import type { SearchProvider } from "@/lib/search";
import { Logo } from "@/components/Logo";
import { Footer } from "@/components/Footer";
import { SearchBox } from "@/components/SearchBox";
import { OrbitStage } from "@/views/orbit/OrbitStage";

const ListView = dynamic(
  () => import("@/views/list/ListView").then((m) => m.ListView),
  {
    loading: () => (
      <div className="mx-auto max-w-6xl px-4 py-12 text-sm text-[var(--mute)] sm:px-6">
        Loading model list&hellip;
      </div>
    ),
  },
);

const ModelDetailDrawer = dynamic(
  () => import("@/components/ModelDetailDrawer").then((m) => m.ModelDetailDrawer),
);

const CompareModal = dynamic(
  () => import("@/components/CompareModal").then((m) => m.CompareModal),
);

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
  githubStars?: number | null;
  srOnlyDirectory?: React.ReactNode;
}

export function CheckModelsApp({
  companies,
  models,
  presets,
  lastUpdatedLabel,
  githubStars = null,
  srOnlyDirectory,
}: CheckModelsAppProps) {
  const appRootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const didInitFromUrlRef = useRef(false);
  const [mobilePrototype, setMobilePrototype] = useState<"a" | "b" | undefined>(undefined);
  const [view, setView] = useState<ViewMode>("orbit");
  const [activeCompany, setActiveCompany] = useState<CompanySlug | "all">(
    companies[0]?.slug ?? "anthropic",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [nerdStats, setNerdStats] = useState(false);
  const [githubToast, setGithubToast] = useState<string | null>(null);
  const [exploreFilters, setExploreFilters] = useState<ExploreFilterState>(() =>
    clearExploreFilters(),
  );

  // Hydrate URL query params on mount so initial SSR HTML renders the hero without Suspense bailout
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.toString()) {
      didInitFromUrlRef.current = true;
      return;
    }
    queueMicrotask(() => {
      const rawM = params.get("m");
      if (rawM === "a" || rawM === "b") setMobilePrototype(rawM);

      const v = params.get("view");
      if (v === "orbit" || v === "list" || v === "explore") setView(v);

      const c = params.get("company");
      if (c === "all" || (c && companies.some((comp) => comp.slug === c))) {
        setActiveCompany(c);
      }

      const q = params.get("q");
      if (q) setSearchQuery(q);

      const m = params.get("model");
      if (m && models.some((mod) => mod.slug === m)) setSelectedSlug(m);

      const cmp = params.get("compare");
      if (cmp) {
        setCompareSlugs(
          cmp
            .split(",")
            .filter((slug) => models.some((mod) => mod.slug === slug))
            .slice(0, 3),
        );
      }

      setExploreFilters(parseFilterStateFromSearchParams(params));
      didInitFromUrlRef.current = true;
    });
  }, [companies, models]);

  const handleSearchChange = useCallback((nextQuery: string) => {
    setSearchQuery(nextQuery);
    setExploreFilters((prev) => applySearchQueryToFilterState(prev, nextQuery));
  }, []);

  const handleExploreFiltersChange = useCallback((next: ExploreFilterState) => {
    setExploreFilters(next);
    setSearchQuery(next.search);
  }, []);

  useEffect(() => {
    if (!githubToast) return;
    const timer = window.setTimeout(() => setGithubToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [githubToast]);

  // Keep --header-h synced with actual header height so sticky CompanyTabs never hides behind header
  useEffect(() => {
    const headerEl = headerRef.current;
    const rootEl = appRootRef.current;
    if (!headerEl || !rootEl) return;

    const syncHeight = () => {
      const h = Math.ceil(headerEl.getBoundingClientRect().height);
      if (h > 0) rootEl.style.setProperty("--header-h", `${h}px`);
    };
    syncHeight();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncHeight);
    observer.observe(headerEl);
    return () => observer.disconnect();
  }, []);

  // Sync URL state
  useEffect(() => {
    if (!didInitFromUrlRef.current) return;
    let params = new URLSearchParams();
    if (view !== "orbit") params.set("view", view);
    if (view === "list" && activeCompany !== (companies[0]?.slug ?? "anthropic")) {
      params.set("company", activeCompany);
    }
    if (view === "explore") {
      params = serializeFilterStateToSearchParams(exploreFilters, params);
    } else if (searchQuery.trim()) {
      params.set("q", searchQuery.trim());
    }
    if (selectedSlug) params.set("model", selectedSlug);
    if (compareSlugs.length > 0) params.set("compare", compareSlugs.join(","));
    if (mobilePrototype) params.set("m", mobilePrototype);
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [view, activeCompany, companies, searchQuery, selectedSlug, compareSlugs, exploreFilters, mobilePrototype]);

  // Keyboard shortcut 'C' to open compare modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.key === "c" || e.key === "C") &&
        !e.metaKey &&
        !e.ctrlKey &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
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

  const [searchState, setSearchState] = useState<{
    models: ModelItem[];
    provider: SearchProvider;
  } | null>(null);

  const parsedQuery = useMemo(() => parseQuery(searchQuery), [searchQuery]);
  const searchProvider = searchState?.models === models ? searchState.provider : null;

  useEffect(() => {
    if (!parsedQuery.textTerms || searchProvider) return;
    let cancelled = false;
    void import("@/lib/search").then(({ MiniSearchProvider }) => {
      if (cancelled) return;
      setSearchState({
        models,
        provider: new MiniSearchProvider(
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
      });
    });
    return () => {
      cancelled = true;
    };
  }, [models, parsedQuery.textTerms, searchProvider]);

  const filteredModels = useMemo(
    () =>
      filterAndSortModels(models, {
        parsedQuery,
        searchProvider,
        allowAaMetrics: true,
      }),
    [models, parsedQuery, searchProvider],
  );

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

  const [orbitModels, setOrbitModels] = useState<ModelItem[]>(() =>
    pickOrbitModels(filteredModels, { count: 12, rng: () => 0.5 }),
  );

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setOrbitModels(pickOrbitModels(filteredModels, { count: 12 }));
    });
    return () => cancelAnimationFrame(id);
  }, [filteredModels]);

  const handleShuffleOrbit = useCallback(() => {
    setOrbitModels((prev) =>
      pickOrbitModels(filteredModels, {
        count: 12,
        exclude: prev.map((m) => m.slug),
      }),
    );
  }, [filteredModels]);

  return (
    <div ref={appRootRef} className="flex min-h-screen flex-col">
      {/* Top Bar */}
      <header
        ref={headerRef}
        className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--paper)]/90 backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6 sm:py-3">
          {/* Left: checkModels Logo */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <button
              type="button"
              onClick={() => setView("orbit")}
              className="touch-target-44 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
            >
              <Logo />
            </button>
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

          {/* Right: GitHub Stars */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setGithubToast("Opening GitHub — star checkModels if it helps!")}
              data-testid="header-github-link"
              className="touch-target-44 inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:px-3 sm:py-1.5 sm:text-xs"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5 fill-current">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="h-3 w-3 fill-current text-[var(--mute)]"
              >
                <path d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z" />
              </svg>
              <span className="sr-only">View checkModels on GitHub (</span>
              <span className="font-mono tabular-nums" data-testid="header-github-stars">
                {formatStarCount(githubStars ?? 0)}
              </span>
              <span className="sr-only"> stars)</span>
            </a>
          </div>
        </div>
      </header>

      {/* Active View Plugin */}
      <main className="flex-1">
        {srOnlyDirectory}
        {view === "orbit" && (
          <OrbitStage
            models={orbitModels}
            onSelectModel={(slug) => setSelectedSlug(slug)}
            onSwitchToList={() => setView("list")}
            onShuffle={handleShuffleOrbit}
            mobilePrototype={mobilePrototype}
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
            lastUpdatedLabel={lastUpdatedLabel}
            onSelectCompany={setActiveCompany}
            onSelectPreset={handleSearchChange}
            onToggleNerd={() => setNerdStats((prev) => !prev)}
            onSelectModel={(slug) => setSelectedSlug(slug)}
            onToggleCompare={toggleCompare}
            onBackToOrbit={() => setView("orbit")}
            onOpenAnalytics={() => setView("explore")}
          />
        )}

        {view === "explore" && (
          <ExploreView
            companies={companies}
            models={models}
            filterState={exploreFilters}
            onFilterStateChange={handleExploreFiltersChange}
            onBackToList={() => setView("list")}
          />
        )}
      </main>

      <Footer onSelectView={setView} />

      {/* Visible Compare Floating Dock */}
      {compareSlugs.length > 0 && (
        <button
          type="button"
          onClick={() => setCompareOpen(true)}
          data-testid="compare-dock-button"
          className={`fixed right-4 z-40 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--ink)] px-4 py-2 text-xs font-medium text-[var(--paper)] shadow-lg transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:right-6 ${
            view === "orbit" ? "bottom-20 md:bottom-20" : "bottom-5 sm:bottom-6"
          }`}
        >
          <span>Compare ({compareSlugs.length}/3)</span>
        </button>
      )}

      {/* Detail Drawer */}
      {selectedModel && (
        <ModelDetailDrawer
          model={selectedModel}
          isCompared={compareSlugs.includes(selectedModel.slug)}
          canAddCompare={compareSlugs.length < 3}
          onClose={() => setSelectedSlug(null)}
          onToggleCompare={toggleCompare}
        />
      )}

      {/* Compare Modal */}
      {compareOpen && (
        <CompareModal
          open={compareOpen}
          models={comparedModels}
          onClose={() => setCompareOpen(false)}
          onRemove={(slug) => setCompareSlugs((prev) => prev.filter((s) => s !== slug))}
        />
      )}

      {/* GitHub Star Toast */}
      {githubToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="github-star-toast"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[var(--ink)] px-4 py-2 text-xs font-medium text-[var(--paper)] shadow-lg"
        >
          {githubToast}
        </div>
      )}
    </div>
  );
}
