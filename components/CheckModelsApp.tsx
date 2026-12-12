"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { CompanyItem, CompanySlug, ModelItem, UsePickerPreset } from "@/lib/data/types";
import {
  applySearchQueryToFilterState,
  parseFilterStateFromSearchParams,
  serializeFilterStateToSearchParams,
  type ExploreFilterState,
} from "@/lib/filters";
import { formatStarCount, GITHUB_REPO_URL } from "@/lib/github/stars";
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
  githubStars?: number | null;
}

export function CheckModelsApp({
  companies,
  models,
  presets,
  githubStars = null,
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
  const [githubToast, setGithubToast] = useState<string | null>(null);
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

  useEffect(() => {
    if (!githubToast) return;
    const timer = window.setTimeout(() => setGithubToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [githubToast]);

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

  const orbitModels = useMemo(() => {
    const byCompany = new Map<string, ModelItem[]>();
    for (const m of filteredModels) {
      const list = byCompany.get(m.companySlug) ?? [];
      list.push(m);
      byCompany.set(m.companySlug, list);
    }
    const picked: ModelItem[] = [];
    const queues = Array.from(byCompany.values());
    let round = 0;
    while (picked.length < 14 && queues.some((q) => round < q.length)) {
      for (const q of queues) {
        if (round < q.length && picked.length < 14) {
          picked.push(q[round]!);
        }
      }
      round += 1;
    }
    return picked;
  }, [filteredModels]);

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--paper)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6 sm:py-3">
          {/* Left: checkModels Logo & subtle count */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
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

          {/* Right: Compare Tray + GitHub Stars */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors sm:px-3.5 sm:py-1.5 sm:text-xs ${
                compareSlugs.length > 0
                  ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]"
              }`}
            >
              Compare ({compareSlugs.length}/3)
            </button>

            <span aria-hidden="true" className="hidden h-4 w-px bg-[var(--line)] sm:block" />

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setGithubToast("Opening GitHub — star checkModels if it helps!")}
              aria-label={`View checkModels on GitHub (${githubStars ?? 0} stars)`}
              data-testid="header-github-link"
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:px-3 sm:py-1.5 sm:text-xs"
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
              <span className="font-mono tabular-nums" data-testid="header-github-stars">
                {formatStarCount(githubStars ?? 0)}
              </span>
            </a>
          </div>
        </div>
      </header>

      {/* Active View Plugin */}
      <main className="flex-1">
        {view !== "orbit" && (
          <nav
            aria-label="View navigation"
            className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 pt-4 sm:px-6"
          >
            <div className="flex flex-wrap items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)]/80 p-1 text-xs">
              <button
                type="button"
                onClick={() => setView("orbit")}
                className="rounded-full px-3 py-1 text-[var(--mute)] transition-colors hover:text-[var(--ink)]"
              >
                Orbit
              </button>
              <button
                type="button"
                onClick={() => setView("list")}
                className={`rounded-full px-3 py-1 transition-colors ${
                  view === "list"
                    ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                Company Table
              </button>
              <button
                type="button"
                onClick={() => setView("explore")}
                className={`rounded-full px-3 py-1 transition-colors ${
                  view === "explore"
                    ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                Explore
              </button>
              <Link
                href="/benchmarks"
                className="rounded-full px-3 py-1 text-[var(--mute)] transition-colors hover:text-[var(--ink)]"
              >
                Benchmarks
              </Link>
            </div>
          </nav>
        )}

        {view === "orbit" && (
          <OrbitView
            models={orbitModels}
            onSelectModel={(slug) => setSelectedSlug(slug)}
            onSwitchToList={() => setView("list")}
            onSwitchToExplore={() => setView("explore")}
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
            models={models}
            filterState={exploreFilters}
            onFilterStateChange={handleExploreFiltersChange}
          />
        )}
      </main>

      <Footer onSelectView={setView} />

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
