"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CompanyLogo } from "@/components/CompanyLogo";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import type { CompanyItem, CompanySlug } from "@/lib/data/types";
import {
  clearExploreFilters,
  hasActiveFilters,
  type ExploreFilterState,
  type OpenWeightsFilter,
  type ReleasedWithinFilter,
} from "@/lib/filters";
import { ExploreFilterMenu } from "./ExploreFilterMenu";

interface ExploreFilterBarProps {
  companies: CompanyItem[];
  allPoints: ChartPoint[];
  state: ExploreFilterState;
  shownCount: number;
  totalCount: number;
  hasAnyScores: boolean;
  pinnedSlugs: string[];
  onTogglePin: (slug: string) => void;
  onChange: (next: ExploreFilterState) => void;
  onClear: () => void;
}

const INPUT_TYPE_OPTIONS = ["text", "image", "audio", "video"] as const;
const MAX_PRICE_OPTIONS = [
  { value: null, label: "Any" },
  { value: 0.5, label: "≤ $0.50" },
  { value: 1, label: "≤ $1.00" },
  { value: 5, label: "≤ $5.00" },
  { value: 15, label: "≤ $15.00" },
  { value: 30, label: "≤ $30.00" },
] as const;

const MIN_CONTEXT_OPTIONS = [
  { value: null, label: "Any" },
  { value: 128_000, label: "128K+" },
  { value: 200_000, label: "200K+" },
  { value: 1_000_000, label: "1M+" },
] as const;

const RELEASED_OPTIONS: Array<{ value: ReleasedWithinFilter; label: string }> = [
  { value: "all", label: "Any time" },
  { value: "30d", label: "Last 30d" },
  { value: "90d", label: "Last 90d" },
  { value: "180d", label: "Last 180d" },
  { value: "365d", label: "Last 365d" },
];

export function ExploreFilterBar({
  companies,
  allPoints,
  state,
  shownCount,
  totalCount,
  hasAnyScores,
  pinnedSlugs,
  onTogglePin,
  onChange,
  onClear,
}: ExploreFilterBarProps) {
  const [findQuery, setFindQuery] = useState("");
  const [findOpen, setFindOpen] = useState(false);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, []);

  const labCounts = useMemo(() => {
    const map = new Map<CompanySlug, number>();
    for (const p of allPoints) {
      map.set(p.companySlug, (map.get(p.companySlug) ?? 0) + 1);
    }
    return map;
  }, [allPoints]);

  const pinMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return [];
    return allPoints
      .filter((p) => `${p.name} ${p.companyName} ${p.slug}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [allPoints, findQuery]);

  const toggleCompany = (slug: CompanySlug) => {
    const exists = state.companies.includes(slug);
    onChange({
      ...state,
      companies: exists ? state.companies.filter((c) => c !== slug) : [...state.companies, slug],
    });
  };

  const toggleInputType = (mod: string) => {
    const exists = state.inputTypes.includes(mod);
    onChange({
      ...state,
      inputTypes: exists ? state.inputTypes.filter((m) => m !== mod) : [...state.inputTypes, mod],
    });
  };

  const active = hasActiveFilters(state);
  const extraActiveCount =
    state.inputTypes.length +
    (state.maxPrice !== null ? 1 : 0) +
    (state.minScore !== null ? 1 : 0) +
    (state.minContext !== null ? 1 : 0) +
    (state.releasedWithin !== "all" ? 1 : 0) +
    (state.hasScore ? 1 : 0);

  const isPresetOpenBudget = state.openWeights === "open" && state.maxPrice === 1;
  const isPreset1M = state.minContext === 1_000_000;
  const isPreset90d = state.releasedWithin === "90d";
  const isPresetMultimodal = state.inputTypes.includes("image");

  return (
    <section aria-label="Explore filters" className="space-y-2.5">
      {/* Compact single-row toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-2.5">
        {/* Find-to-pin combobox (OpenRouter / LiveBench pattern) */}
        <div className="relative min-w-[180px] flex-1 sm:max-w-[240px]">
          <input
            type="search"
            value={findQuery}
            onFocus={() => setFindOpen(true)}
            onBlur={() => {
              if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
              blurTimerRef.current = setTimeout(() => setFindOpen(false), 160);
            }}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setFindOpen(true);
            }}
            placeholder="Find a model to pin…"
            aria-label="Find a model to pin"
            className="h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--paper)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--mute)] focus:border-[var(--ink)] focus:outline-none"
          />
          {findOpen && pinMatches.length > 0 && (
            <ul
              role="listbox"
              aria-label="Matching models"
              className="absolute left-0 right-0 top-full z-[95] mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-[rgba(244,241,234,0.2)] bg-[#1b1b19] p-1 text-xs shadow-2xl"
            >
              {pinMatches.map((p) => {
                const isPinned = pinnedSlugs.includes(p.slug);
                const disabled = !isPinned && pinnedSlugs.length >= 3;
                return (
                  <li key={p.slug}>
                    <button
                      type="button"
                      disabled={disabled}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onTogglePin(p.slug);
                        setFindQuery("");
                        setFindOpen(false);
                      }}
                      onClick={() => {
                        onTogglePin(p.slug);
                        setFindQuery("");
                        setFindOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--paper)] disabled:opacity-40"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <CompanyLogo slug={p.companySlug} size={14} />
                        <span className="truncate font-medium text-[#f4f1ea]">{p.name}</span>
                      </span>
                      <span className="shrink-0 text-[10px] text-[#9b978e]">
                        {isPinned ? "Unpin" : "Pin"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Labs multi-select dropdown */}
        <ExploreFilterMenu
          label={state.companies.length === 0 ? "All labs" : "Labs"}
          activeCount={state.companies.length}
          widthClass="w-72"
        >
          {() => (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#9b978e]">
                  Filter by lab
                </span>
                {state.companies.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChange({ ...state, companies: [] })}
                    className="text-[11px] text-[#d6d2c9] underline underline-offset-2 hover:text-[#f4f1ea]"
                  >
                    Reset labs
                  </button>
                )}
              </div>
              <div className="grid max-h-64 grid-cols-1 gap-1 overflow-y-auto pr-0.5">
                {companies.map((c) => {
                  const selected = state.companies.includes(c.slug);
                  const count = labCounts.get(c.slug) ?? 0;
                  return (
                    <button
                      key={c.slug}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleCompany(c.slug)}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                        selected
                          ? "bg-[#f4f1ea] font-medium text-[#121211]"
                          : "text-[#f4f1ea] hover:bg-[#121211]"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <CompanyLogo slug={c.slug} size={14} />
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          selected ? "text-[#121211]/70" : "text-[#9b978e]"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </ExploreFilterMenu>

        {/* Weights segmented toggle */}
        <div
          role="group"
          aria-label="Open weights filter"
          className="inline-flex h-9 items-center gap-0.5 rounded-lg border border-[var(--line)] bg-[var(--paper)] p-0.5 text-xs"
        >
          {(
            [
              { id: "any", label: "Any" },
              { id: "open", label: "Open" },
              { id: "closed", label: "Closed" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={state.openWeights === opt.id}
              onClick={() => onChange({ ...state, openWeights: opt.id as OpenWeightsFilter })}
              className={`h-full rounded-md px-2.5 transition-colors ${
                state.openWeights === opt.id
                  ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                  : "text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* More filters dark popover */}
        <ExploreFilterMenu label="Filters" activeCount={extraActiveCount} widthClass="w-72">
          {() => (
            <div className="space-y-3.5">
              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9b978e]">
                  Input modalities
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {INPUT_TYPE_OPTIONS.map((mod) => {
                    const selected = state.inputTypes.includes(mod);
                    return (
                      <button
                        key={mod}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleInputType(mod)}
                        className={`rounded-md border px-2.5 py-1 text-[11px] capitalize transition-colors ${
                          selected
                            ? "border-[#f4f1ea] bg-[#f4f1ea] font-medium text-[#121211]"
                            : "border-[rgba(244,241,234,0.18)] bg-[#121211] text-[#d6d2c9] hover:border-[#f4f1ea]"
                        }`}
                      >
                        {mod}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9b978e]">
                  Max blended ($/1M)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {MAX_PRICE_OPTIONS.map((opt) => {
                    const selected = state.maxPrice === opt.value;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onChange({ ...state, maxPrice: opt.value })}
                        className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                          selected
                            ? "border-[#f4f1ea] bg-[#f4f1ea] font-medium text-[#121211]"
                            : "border-[rgba(244,241,234,0.18)] bg-[#121211] text-[#d6d2c9] hover:border-[#f4f1ea]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9b978e]">
                  Min context window
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {MIN_CONTEXT_OPTIONS.map((opt) => {
                    const selected = state.minContext === opt.value;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onChange({ ...state, minContext: opt.value })}
                        className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                          selected
                            ? "border-[#f4f1ea] bg-[#f4f1ea] font-medium text-[#121211]"
                            : "border-[rgba(244,241,234,0.18)] bg-[#121211] text-[#d6d2c9] hover:border-[#f4f1ea]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9b978e]">
                  Released
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {RELEASED_OPTIONS.map((opt) => {
                    const selected = state.releasedWithin === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onChange({ ...state, releasedWithin: opt.value })}
                        className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                          selected
                            ? "border-[#f4f1ea] bg-[#f4f1ea] font-medium text-[#121211]"
                            : "border-[rgba(244,241,234,0.18)] bg-[#121211] text-[#d6d2c9] hover:border-[#f4f1ea]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {hasAnyScores && (
                <label className="flex cursor-pointer items-center gap-2 border-t border-[rgba(244,241,234,0.12)] pt-2.5 text-[#f4f1ea]">
                  <input
                    type="checkbox"
                    checked={state.hasScore}
                    onChange={(e) => onChange({ ...state, hasScore: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#f4f1ea]"
                  />
                  <span>Scored models only</span>
                </label>
              )}
            </div>
          )}
        </ExploreFilterMenu>

        {/* Count & Clear */}
        <div className="ml-auto flex items-center gap-2.5 px-1 text-xs text-[var(--mute)]">
          <span data-testid="explore-count" className="whitespace-nowrap">
            Showing <strong className="font-medium text-[var(--ink)]">{shownCount}</strong> of{" "}
            {totalCount}
          </span>
          {active && (
            <button
              type="button"
              onClick={onClear}
              className="whitespace-nowrap underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Slim quick preset chip row */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
        <span className="mr-1 shrink-0 text-[var(--mute)]">Presets</span>
        <button
          type="button"
          aria-pressed={isPresetOpenBudget}
          onClick={() =>
            onChange(
              isPresetOpenBudget
                ? { ...state, openWeights: "any", maxPrice: null }
                : { ...state, openWeights: "open", maxPrice: 1 },
            )
          }
          className={`shrink-0 rounded-full border px-2.5 py-1 transition-colors ${
            isPresetOpenBudget
              ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
              : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
          }`}
        >
          Open ≤ $1
        </button>
        <button
          type="button"
          aria-pressed={isPreset1M}
          onClick={() => onChange({ ...state, minContext: isPreset1M ? null : 1_000_000 })}
          className={`shrink-0 rounded-full border px-2.5 py-1 transition-colors ${
            isPreset1M
              ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
              : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
          }`}
        >
          1M+ context
        </button>
        <button
          type="button"
          aria-pressed={isPreset90d}
          onClick={() => onChange({ ...state, releasedWithin: isPreset90d ? "all" : "90d" })}
          className={`shrink-0 rounded-full border px-2.5 py-1 transition-colors ${
            isPreset90d
              ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
              : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
          }`}
        >
          Last 90d
        </button>
        <button
          type="button"
          aria-pressed={isPresetMultimodal}
          onClick={() => toggleInputType("image")}
          className={`shrink-0 rounded-full border px-2.5 py-1 transition-colors ${
            isPresetMultimodal
              ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
              : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
          }`}
        >
          Vision
        </button>
        {active && (
          <button
            type="button"
            onClick={() => onChange(clearExploreFilters())}
            className="shrink-0 rounded-full px-2 py-1 text-[var(--mute)] hover:text-[var(--ink)]"
          >
            Reset all
          </button>
        )}
      </div>
    </section>
  );
}
