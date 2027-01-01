"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_COMPARE_MODELS } from "@/lib/compare-matrix";
import type { CompanyItem, CompanySlug, ModelItem, UsePickerPreset } from "@/lib/data/types";
import {
  applySearchQueryToFilterState,
  clearExploreFilters,
  parseFilterStateFromSearchParams,
  serializeFilterStateToSearchParams,
  type ExploreFilterState,
} from "@/lib/filters";
import { formatStarCount, GITHUB_REPO_URL } from "@/lib/github/stars";
import { getBenchmarkCoverage } from "@/lib/model-display";
import { pickOrbitModels } from "@/lib/orbit";
import { parseQuery } from "@/lib/query";
import { filterAndSortModels } from "@/lib/query/filter-models";
import type { SearchProvider } from "@/lib/search";
import { Logo } from "@/components/Logo";
import { ModelToolsPillNav } from "@/components/ModelToolsPillNav";
import { Footer } from "@/components/Footer";
import { SearchBox } from "@/components/SearchBox";
import { OrbitStage } from "@/views/orbit/OrbitStage";

const ListView = dynamic(() => import("@/views/list/ListView").then((m) => m.ListView), {
  loading: () => (
    <div className="mx-auto min-h-[60vh] max-w-6xl px-4 py-12 text-sm text-[var(--mute)] sm:px-6">
      Loading model list&hellip;
    </div>
  ),
});

const ModelDetailDrawer = dynamic(() =>
  import("@/components/ModelDetailDrawer").then((m) => m.ModelDetailDrawer),
);

const loadExploreView = () => import("@/views/explore/ExploreView").then((m) => m.ExploreView);

const ExploreView = dynamic(loadExploreView, {
  loading: () => (
    <div className="mx-auto min-h-[60vh] max-w-6xl px-4 py-12 text-sm text-[var(--mute)] sm:px-6">
      Loading Explore chart&hellip;
    </div>
  ),
});

type ViewMode = "orbit" | "list" | "explore";

interface CheckModelsAppProps {
  companies: CompanyItem[];
  models: ModelItem[];
  presets: UsePickerPreset[];
  lastUpdatedLabel: string;
  githubStars?: number | null;
  initialView?: ViewMode;
  initialCompany?: string;
}

function resolveValidCompany(
  raw: string | undefined,
  companies: CompanyItem[],
): CompanySlug | "all" {
  if (!raw || raw === "all") return "all";
  return companies.some((comp) => comp.slug === raw) ? raw : "all";
}

export function CheckModelsApp({
  companies,
  models,
  presets,
  lastUpdatedLabel,
  githubStars = null,
  initialView = "orbit",
  initialCompany,
}: CheckModelsAppProps) {
  const router = useRouter();
  const appRootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const didInitFromUrlRef = useRef(false);
  const skipNextUrlSyncRef = useRef(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileSearchFocusSignal, setMobileSearchFocusSignal] = useState(0);
  const [mobilePrototype, setMobilePrototype] = useState<"a" | "b" | undefined>(undefined);
  const [view, setView] = useState<ViewMode>(initialView);
  const [activeCompany, setActiveCompany] = useState<CompanySlug | "all">(() =>
    resolveValidCompany(initialCompany, companies),
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);
  const [nerdStats, setNerdStats] = useState(false);
  const [githubToast, setGithubToast] = useState<string | null>(null);
  const [exploreFilters, setExploreFilters] = useState<ExploreFilterState>(() =>
    clearExploreFilters(),
  );
  const benchmarkCoverage = useMemo(() => getBenchmarkCoverage(models), [models]);

  // Hydrate URL query params on mount and keep state synced with browser Back/Forward
  useEffect(() => {
    const syncFromLocation = () => {
      const params = new URLSearchParams(window.location.search);

      // Legacy /?compare=a,b share links redirect directly to /compare?models=a,b
      const cmp = params.get("compare");
      if (cmp) {
        const validCompare = Array.from(
          new Set(
            cmp
              .split(",")
              .map((s) => s.trim())
              .filter((slug) => models.some((mod) => mod.slug === slug)),
          ),
        ).slice(0, MAX_COMPARE_MODELS);
        if (validCompare.length > 0) {
          router.replace(`/compare?models=${encodeURIComponent(validCompare.join(","))}`);
          return;
        }
      }

      const rawM = params.get("m");
      setMobilePrototype(rawM === "a" || rawM === "b" ? rawM : undefined);

      const v = params.get("view");
      setView(v === "orbit" || v === "list" || v === "explore" ? v : initialView);

      const c = params.get("company");
      if (c === "all" || (c && companies.some((comp) => comp.slug === c))) {
        setActiveCompany(c);
      } else {
        setActiveCompany(resolveValidCompany(initialCompany, companies));
      }

      setSearchQuery((params.get("q") ?? "").slice(0, 120));

      const m = params.get("model");
      setSelectedSlug(m && models.some((mod) => mod.slug === m) ? m : null);

      setExploreFilters(parseFilterStateFromSearchParams(params));
      didInitFromUrlRef.current = true;
    };

    const handlePopState = () => {
      skipNextUrlSyncRef.current = true;
      syncFromLocation();
    };

    const params = new URLSearchParams(window.location.search);
    if (!params.toString()) {
      didInitFromUrlRef.current = true;
    } else {
      queueMicrotask(syncFromLocation);
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [companies, models, initialView, initialCompany, router]);

  // Prefetch the D3 Analytics chunk on hover/focus so switching feels instant
  const prefetchExploreView = useCallback(() => {
    void loadExploreView();
  }, []);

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

  // Sync URL state (debounce searchQuery updates so typing stays snappy)
  const prevSearchQueryRef = useRef(searchQuery);
  useEffect(() => {
    if (!didInitFromUrlRef.current) return;
    let params = new URLSearchParams();
    if (view !== "orbit") params.set("view", view);
    if (view === "list" && activeCompany !== "all") {
      params.set("company", activeCompany);
    }
    if (view === "explore") {
      params = serializeFilterStateToSearchParams(exploreFilters, params);
    } else if (searchQuery.trim()) {
      params.set("q", searchQuery.trim());
    }
    if (selectedSlug) params.set("model", selectedSlug);
    if (mobilePrototype) params.set("m", mobilePrototype);
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    const currentUrl = `${window.location.pathname}${window.location.search}`;

    const searchChanged = prevSearchQueryRef.current !== searchQuery;
    prevSearchQueryRef.current = searchQuery;

    if (skipNextUrlSyncRef.current) {
      skipNextUrlSyncRef.current = false;
      return;
    }

    if (nextUrl === currentUrl) return;

    if (searchChanged) {
      const timer = window.setTimeout(() => {
        if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
          window.history.replaceState(null, "", nextUrl);
        }
      }, 200);
      return () => window.clearTimeout(timer);
    }

    window.history.replaceState(null, "", nextUrl);
  }, [view, activeCompany, searchQuery, selectedSlug, exploreFilters, mobilePrototype]);

  // Close mobile menu on Escape (restoring focus) or outside click
  useEffect(() => {
    if (!mobileMenuOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMobileMenuOpen(false);
        setMobileSearchFocusSignal(0);
        menuButtonRef.current?.focus();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
        setMobileSearchFocusSignal(0);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [mobileMenuOpen]);

  // Automatically close mobile menu/search if viewport grows to >= 640px
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 640px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setMobileMenuOpen(false);
        setMobileSearchOpen(false);
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const compareHref = useMemo(
    () =>
      compareSlugs.length > 0
        ? `/compare?models=${encodeURIComponent(compareSlugs.join(","))}`
        : "/compare",
    [compareSlugs],
  );

  // Keyboard shortcut 'C' to jump straight to /compare
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        (e.key === "c" || e.key === "C") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        activeEl?.tagName !== "INPUT" &&
        activeEl?.tagName !== "TEXTAREA" &&
        activeEl?.tagName !== "SELECT" &&
        !activeEl?.isContentEditable &&
        !selectedSlug
      ) {
        if (compareSlugs.length > 0) {
          e.preventDefault();
          router.push(compareHref);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compareSlugs.length, compareHref, selectedSlug, router]);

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
      if (prev.length >= MAX_COMPARE_MODELS) return prev;
      return [...prev, slug];
    });
  }, []);

  const selectedModel = useMemo(
    () => models.find((m) => m.slug === selectedSlug) ?? null,
    [models, selectedSlug],
  );

  const [orbitModels, setOrbitModels] = useState<ModelItem[]>(() =>
    pickOrbitModels(filteredModels, { count: 12, rng: () => 0.5 }),
  );

  useEffect(() => {
    if (view !== "orbit") return;
    const id = requestAnimationFrame(() => {
      setOrbitModels(pickOrbitModels(filteredModels, { count: 12 }));
    });
    return () => cancelAnimationFrame(id);
  }, [filteredModels, view]);

  const handleShuffleOrbit = useCallback(() => {
    setOrbitModels((prev) =>
      pickOrbitModels(filteredModels, {
        count: 12,
        exclude: prev.map((m) => m.slug),
      }),
    );
  }, [filteredModels]);

  const handleHiddenSlash = useCallback(() => {
    setMobileMenuOpen(false);
    setMobileSearchOpen(true);
    setMobileSearchFocusSignal((n) => n + 1);
  }, []);

  return (
    <div ref={appRootRef} className="flex min-h-screen flex-col">
      {/* Top Bar */}
      <header
        ref={headerRef}
        className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--paper)]/80 backdrop-blur-2xl backdrop-saturate-150"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6 sm:py-3 md:grid md:grid-cols-[1fr_auto_1fr] md:items-center">
          {/* Left: checkModels Logo */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-4 md:justify-self-start">
            <button
              type="button"
              onClick={() => {
                setView("orbit");
                setMobileMenuOpen(false);
                setMobileSearchOpen(false);
              }}
              className="touch-target-44 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
            >
              <Logo />
            </button>
          </div>

          {/* Center: Model tools pill nav on Analytics, Search on Orbit/List */}
          {view === "explore" ? (
            <ModelToolsPillNav isAnalyticsActive onBackToList={() => setView("list")} />
          ) : (
            <div className="hidden sm:block sm:w-full sm:max-w-[360px] md:w-[340px] md:justify-self-center lg:w-[360px]">
              <SearchBox
                value={searchQuery}
                onChange={handleSearchChange}
                parsedQuery={parsedQuery}
                suggestions={filteredModels}
                onSelectModel={(slug) => setSelectedSlug(slug)}
                onHiddenSlash={mobileSearchOpen || mobileMenuOpen ? undefined : handleHiddenSlash}
              />
            </div>
          )}

          {/* Right: Mobile Search Trigger + GitHub Stars + Mobile Menu Button */}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2 md:ml-0 md:justify-self-end">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setMobileSearchOpen((prev) => {
                  const next = !prev;
                  if (next) setMobileSearchFocusSignal((n) => n + 1);
                  return next;
                });
              }}
              data-testid="mobile-search-button"
              aria-label={mobileSearchOpen ? "Close search" : "Search models"}
              aria-expanded={mobileSearchOpen}
              className="touch-target-44 inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:hidden"
            >
              <svg
                aria-hidden="true"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </button>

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
              {githubStars !== null ? (
                <>
                  <span className="sr-only">View checkModels on GitHub (</span>
                  <span className="font-mono tabular-nums" data-testid="header-github-stars">
                    {formatStarCount(githubStars)}
                  </span>
                  <span className="sr-only"> stars)</span>
                </>
              ) : (
                <span className="sr-only">View checkModels on GitHub</span>
              )}
            </a>

            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => {
                setMobileSearchOpen(false);
                setMobileSearchFocusSignal(0);
                setMobileMenuOpen((prev) => !prev);
              }}
              data-testid="mobile-menu-button"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-menu"
              className="touch-target-44 inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:hidden"
            >
              {mobileMenuOpen ? (
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                >
                  <path d="M4 4l8 8M12 4l-8 8" />
                </svg>
              ) : (
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                >
                  <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Keep SearchBox accessible in Explore/Analytics mode on desktop */}
        {view === "explore" && (
          <div className="hidden border-t border-[var(--line)]/70 px-6 py-2 sm:block">
            <SearchBox
              value={searchQuery}
              onChange={handleSearchChange}
              parsedQuery={parsedQuery}
              suggestions={filteredModels}
              onSelectModel={(slug) => setSelectedSlug(slug)}
            />
          </div>
        )}

        {/* Inline compact search bar for mobile (<sm) without opening hamburger menu */}
        {mobileSearchOpen && !mobileMenuOpen && (
          <div
            data-testid="mobile-search-bar"
            className="border-t border-[var(--line)] bg-[var(--paper)] px-3 py-2.5 sm:hidden"
          >
            <SearchBox
              value={searchQuery}
              onChange={handleSearchChange}
              parsedQuery={parsedQuery}
              suggestions={filteredModels}
              focusSignal={mobileSearchFocusSignal}
              onSelectModel={(slug) => {
                setSelectedSlug(slug);
                setMobileSearchOpen(false);
                setMobileSearchFocusSignal(0);
              }}
            />
          </div>
        )}

        {/* Mobile Menu Dropdown */}
        {mobileMenuOpen && (
          <div
            id="mobile-nav-menu"
            className="absolute inset-x-0 top-full max-h-[calc(100dvh-var(--header-h,56px))] overflow-y-auto border-b border-[var(--line)] bg-[var(--paper)] px-3 py-4 shadow-2xl sm:hidden"
          >
            <div className="mx-auto max-w-md space-y-4">
              <SearchBox
                value={searchQuery}
                onChange={handleSearchChange}
                parsedQuery={parsedQuery}
                suggestions={filteredModels}
                focusSignal={mobileSearchFocusSignal}
                onSelectModel={(slug) => {
                  setSelectedSlug(slug);
                  setMobileMenuOpen(false);
                  setMobileSearchFocusSignal(0);
                }}
              />

              <div className="space-y-1.5">
                <p className="px-1 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
                  Views
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "orbit", label: "Orbit" },
                      { id: "list", label: "Model list" },
                      { id: "explore", label: "Analytics" },
                    ] as const
                  ).map((item) => {
                    const active = view === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onMouseEnter={item.id === "explore" ? prefetchExploreView : undefined}
                        onFocus={item.id === "explore" ? prefetchExploreView : undefined}
                        onClick={() => {
                          setView(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                          active
                            ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                            : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                {compareSlugs.length > 0 && (
                  <Link
                    href={compareHref}
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                  >
                    Compare ({compareSlugs.length}/{MAX_COMPARE_MODELS}) &rarr;
                  </Link>
                )}
              </div>

              <nav aria-label="Mobile navigation" className="space-y-1.5">
                <p className="px-1 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
                  Pages
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { href: "/compare", label: "Compare" },
                    { href: "/benchmarks", label: "Benchmarks" },
                    { href: "/changelog", label: "Changelog" },
                    { href: "/use/coding-agents", label: "Use cases" },
                    { href: "/glossary", label: "Glossary" },
                  ].map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex min-h-[44px] items-center justify-between rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                    >
                      <span>{item.label}</span>
                      <span aria-hidden="true" className="text-[var(--mute)]">
                        &rarr;
                      </span>
                    </Link>
                  ))}
                </div>
              </nav>
            </div>
          </div>
        )}
      </header>

      {/* Active View Plugin */}
      <main className="flex-1">
        {view === "orbit" && (
          <OrbitStage
            models={orbitModels}
            onSelectModel={(slug) => setSelectedSlug(slug)}
            onSwitchToList={() => setView("list")}
            onShuffle={handleShuffleOrbit}
            mobilePrototype={mobilePrototype}
            benchmarkCoverage={benchmarkCoverage}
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
            benchmarkCoverage={benchmarkCoverage}
            onSelectCompany={setActiveCompany}
            onSelectPreset={handleSearchChange}
            onToggleNerd={() => setNerdStats((prev) => !prev)}
            onSelectModel={(slug) => setSelectedSlug(slug)}
            onToggleCompare={toggleCompare}
            onBackToOrbit={() => setView("orbit")}
            onOpenAnalytics={() => setView("explore")}
            onPrefetchAnalytics={prefetchExploreView}
            onClearSearch={() => handleSearchChange("")}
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

      {/* Visible Compare Floating Dock — navigates straight to /compare */}
      {compareSlugs.length > 0 && (
        <Link
          href={compareHref}
          data-testid="compare-dock-button"
          title="Open side-by-side comparison (shortcut: C)"
          className={`fixed right-4 z-40 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--ink)] px-4 py-2 text-xs font-medium text-[var(--paper)] shadow-lg transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:right-6 ${
            view === "orbit" ? "bottom-20 md:bottom-20" : "bottom-5 sm:bottom-6"
          }`}
        >
          <span>
            Compare ({compareSlugs.length}/{MAX_COMPARE_MODELS}) &rarr;
          </span>
        </Link>
      )}

      {/* Detail Drawer */}
      {selectedModel && (
        <ModelDetailDrawer
          model={selectedModel}
          isCompared={compareSlugs.includes(selectedModel.slug)}
          canAddCompare={compareSlugs.length < MAX_COMPARE_MODELS}
          onClose={() => setSelectedSlug(null)}
          onToggleCompare={toggleCompare}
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
