"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  filterGlossaryTerms,
  type GlossaryCategory,
  type GlossaryCategoryMeta,
  type GlossaryTerm,
} from "@/lib/glossary";
import { GlossaryCard } from "@/components/glossary/GlossaryCard";

interface GlossaryBrowserProps {
  categories: readonly GlossaryCategoryMeta[];
  terms: readonly GlossaryTerm[];
}

const SHORT_CATEGORY_LABELS: Record<GlossaryCategory, string> = {
  pricing: "Pricing",
  specs: "Size & Speed",
  access: "Access",
  building: "APIs",
  benchmarks: "Benchmarks",
};

export function GlossaryBrowser({ categories, terms }: GlossaryBrowserProps) {
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<GlossaryCategory | "all">("all");
  const [compact, setCompact] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const pendingJumpRef = useRef<string | null>(null);

  const filteredTerms = useMemo(
    () => filterGlossaryTerms(terms, query, activeCategory),
    [terms, query, activeCategory],
  );

  const isFiltered = query.trim().length > 0 || activeCategory !== "all";

  const groupedSections = useMemo(() => {
    const map = new Map<GlossaryCategory, GlossaryTerm[]>();
    for (const item of filteredTerms) {
      const list = map.get(item.category);
      if (list) {
        list.push(item);
      } else {
        map.set(item.category, [item]);
      }
    }
    return categories
      .map((cat) => ({
        category: cat,
        items: map.get(cat.id) ?? [],
      }))
      .filter((group) => group.items.length > 0);
  }, [categories, filteredTerms]);

  const handleReset = useCallback(() => {
    setQuery("");
    setActiveCategory("all");
  }, []);

  const handleJumpToTerm = useCallback((termId: string) => {
    pendingJumpRef.current = termId;
    setQuery("");
    setActiveCategory("all");
  }, []);

  useEffect(() => {
    const targetId = pendingJumpRef.current;
    if (!targetId) return;
    const el = document.getElementById(targetId);
    if (el) {
      pendingJumpRef.current = null;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
  }, [filteredTerms]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && document.activeElement === searchRef.current && query) {
        e.preventDefault();
        setQuery("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [query]);

  return (
    <div className="mt-6 space-y-8">
      {/* Minimal controls */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative min-w-[200px] flex-1">
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mute)]"
            >
              <circle cx="7" cy="7" r="4.5" />
              <path d="M10.5 10.5 14 14" strokeLinecap="round" />
            </svg>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter glossary terms"
              placeholder="Search terms..."
              className="h-11 w-full rounded-lg border border-[var(--line)] bg-transparent pl-9 pr-14 text-sm text-[var(--ink)] placeholder:text-[var(--mute)] transition-colors focus:border-[var(--ink)]/50 focus:outline-none sm:h-9"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-xs text-[var(--mute)] transition-colors hover:text-[var(--ink)]"
              >
                Clear
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="View density"
            className="flex shrink-0 items-center gap-3 text-xs"
          >
            <button
              type="button"
              aria-pressed={!compact}
              onClick={() => setCompact(false)}
              className={`transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                !compact
                  ? "font-medium text-[var(--ink)]"
                  : "text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              Detailed
            </button>
            <span aria-hidden="true" className="h-3 w-px bg-[var(--line)]" />
            <button
              type="button"
              aria-pressed={compact}
              onClick={() => setCompact(true)}
              className={`transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                compact
                  ? "font-medium text-[var(--ink)]"
                  : "text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              Compact
            </button>
          </div>
        </div>

        <div className="flex items-end justify-between gap-3 border-b border-[var(--line)]">
          <nav
            aria-label="Glossary categories"
            className="flex min-w-0 flex-nowrap items-center gap-4 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-5"
          >
            <button
              type="button"
              aria-pressed={activeCategory === "all"}
              onClick={() => setActiveCategory("all")}
              className={`-mb-px min-h-[44px] shrink-0 border-b-2 px-1 pb-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:min-h-0 sm:px-0 sm:pb-2.5 ${
                activeCategory === "all"
                  ? "border-[var(--ink)] font-medium text-[var(--ink)]"
                  : "border-transparent text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              All
            </button>
            {categories.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`-mb-px min-h-[44px] shrink-0 border-b-2 px-1 pb-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:min-h-0 sm:px-0 sm:pb-2.5 ${
                    active
                      ? "border-[var(--ink)] font-medium text-[var(--ink)]"
                      : "border-transparent text-[var(--mute)] hover:text-[var(--ink)]"
                  }`}
                >
                  {SHORT_CATEGORY_LABELS[cat.id]}
                </button>
              );
            })}
          </nav>

          <div
            aria-live="polite"
            className="hidden shrink-0 items-center gap-3 pb-2.5 text-xs text-[var(--mute)] sm:flex"
          >
            <span>
              {isFiltered ? `${filteredTerms.length} of ${terms.length}` : `${terms.length} terms`}
            </span>
            {isFiltered && (
              <button
                type="button"
                onClick={handleReset}
                className="underline decoration-[var(--line)] underline-offset-4 transition-colors hover:text-[var(--ink)] hover:decoration-[var(--ink)]"
              >
                Reset
              </button>
            )}
          </div>
        </div>
        {isFiltered && (
          <div className="flex items-center justify-between text-xs text-[var(--mute)] sm:hidden">
            <span>
              {filteredTerms.length} of {terms.length} terms
            </span>
            <button
              type="button"
              onClick={handleReset}
              className="underline decoration-[var(--line)] underline-offset-4 transition-colors hover:text-[var(--ink)]"
            >
              Reset
            </button>
          </div>
        )}
      </div>

      {/* Results */}
      {groupedSections.length === 0 ? (
        <div className="py-16 text-center">
          <p className="text-sm text-[var(--mute)]">No terms match &ldquo;{query.trim()}&rdquo;.</p>
          <button
            type="button"
            onClick={handleReset}
            className="mt-3 text-xs font-medium text-[var(--ink)] underline decoration-[var(--line)] underline-offset-4 hover:decoration-[var(--ink)]"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="space-y-10">
          {groupedSections.map(({ category, items }) => (
            <section
              key={category.id}
              id={category.id}
              aria-labelledby={`heading-${category.id}`}
              className="scroll-mt-28"
            >
              <div className="mb-4">
                <h2
                  id={`heading-${category.id}`}
                  className="font-display text-lg font-semibold text-[var(--ink)]"
                >
                  {category.title}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--mute)]">{category.subtitle}</p>
              </div>

              <div
                className={
                  compact
                    ? "grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
                    : "grid grid-cols-1 gap-4 md:grid-cols-2"
                }
              >
                {items.map((item) => (
                  <GlossaryCard
                    key={item.id}
                    item={item}
                    compact={compact}
                    showCategory={query.trim().length > 0 && activeCategory === "all"}
                    onJumpToTerm={handleJumpToTerm}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
