"use client";

import { CompanyLogo } from "@/components/CompanyLogo";
import type { CompanyItem, CompanySlug } from "@/lib/data/types";
import {
  hasActiveFilters,
  type ExploreFilterState,
  type OpenWeightsFilter,
  type ReleasedWithinFilter,
} from "@/lib/filters";

interface ExploreFilterBarProps {
  companies: CompanyItem[];
  state: ExploreFilterState;
  shownCount: number;
  totalCount: number;
  onChange: (next: ExploreFilterState) => void;
  onClear: () => void;
}

const INPUT_TYPE_OPTIONS = ["text", "image", "audio", "video"] as const;

export function ExploreFilterBar({
  companies,
  state,
  shownCount,
  totalCount,
  onChange,
  onClear,
}: ExploreFilterBarProps) {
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

  return (
    <section
      aria-label="Explore filters"
      className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
        {/* Company logo toggles */}
        <div
          className="flex flex-wrap items-center gap-3 sm:gap-1.5"
          role="group"
          aria-label="Filter by lab"
        >
          {companies.map((c) => {
            const selected = state.companies.includes(c.slug);
            return (
              <button
                key={c.slug}
                type="button"
                aria-pressed={selected}
                title={c.name}
                onClick={() => toggleCompany(c.slug)}
                className={`touch-target-44 inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors ${
                  selected
                    ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink)]"
                }`}
              >
                <CompanyLogo slug={c.slug} className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{c.name}</span>
              </button>
            );
          })}
        </div>

        {/* Count & Clear all text link */}
        <div className="flex items-center gap-3 text-xs text-[var(--mute)]">
          <span data-testid="explore-count">
            Showing <strong className="font-medium text-[var(--ink)]">{shownCount}</strong> of{" "}
            {totalCount}
          </span>
          {active && (
            <button
              type="button"
              onClick={onClear}
              className="touch-target-44 underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
            >
              Clear all
            </button>
          )}
        </div>
      </div>

      {/* Second row: plain controls */}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs">
        {/* Open weights segmented control */}
        <div className="flex items-center gap-2">
          <span className="text-[var(--mute)]">Weights</span>
          <div
            role="group"
            aria-label="Open weights filter"
            className="inline-flex gap-1 rounded-lg border border-[var(--line)] bg-[var(--paper)] p-0.5"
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
                className={`touch-target-44 rounded-md px-2.5 py-1 transition-colors ${
                  state.openWeights === opt.id
                    ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Input types */}
        <div className="flex items-center gap-1.5" role="group" aria-label="Input types">
          <span className="text-[var(--mute)]">Inputs</span>
          {INPUT_TYPE_OPTIONS.map((mod) => {
            const selected = state.inputTypes.includes(mod);
            return (
              <button
                key={mod}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleInputType(mod)}
                className={`touch-target-44 rounded-md border px-2 py-1 capitalize transition-colors ${
                  selected
                    ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                {mod}
              </button>
            );
          })}
        </div>

        {/* Max blended price */}
        <label className="flex items-center gap-1.5 text-[var(--mute)]">
          <span>Max $/1M</span>
          <select
            aria-label="Max blended price"
            value={state.maxPrice === null ? "" : String(state.maxPrice)}
            onChange={(e) =>
              onChange({
                ...state,
                maxPrice: e.target.value ? Number(e.target.value) : null,
              })
            }
            className="rounded-md border border-[var(--line)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          >
            <option value="">Any</option>
            <option value="0.5">&le; $0.50</option>
            <option value="1">&le; $1.00</option>
            <option value="5">&le; $5.00</option>
            <option value="15">&le; $15.00</option>
            <option value="30">&le; $30.00</option>
          </select>
        </label>

        {/* Min score */}
        <label className="flex items-center gap-1.5 text-[var(--mute)]">
          <span>Min score</span>
          <select
            aria-label="Minimum Intelligence Index"
            value={state.minScore === null ? "" : String(state.minScore)}
            onChange={(e) =>
              onChange({
                ...state,
                minScore: e.target.value ? Number(e.target.value) : null,
              })
            }
            className="rounded-md border border-[var(--line)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          >
            <option value="">Any</option>
            <option value="50">50+</option>
            <option value="60">60+</option>
            <option value="65">65+</option>
            <option value="70">70+</option>
          </select>
        </label>

        {/* Min context */}
        <label className="flex items-center gap-1.5 text-[var(--mute)]">
          <span>Min context</span>
          <select
            aria-label="Minimum context window"
            value={state.minContext === null ? "" : String(state.minContext)}
            onChange={(e) =>
              onChange({
                ...state,
                minContext: e.target.value ? Number(e.target.value) : null,
              })
            }
            className="rounded-md border border-[var(--line)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          >
            <option value="">Any</option>
            <option value="128000">128K+</option>
            <option value="200000">200K+</option>
            <option value="1000000">1M+</option>
          </select>
        </label>

        {/* Released within */}
        <label className="flex items-center gap-1.5 text-[var(--mute)]">
          <span>Released</span>
          <select
            aria-label="Released within"
            value={state.releasedWithin}
            onChange={(e) =>
              onChange({
                ...state,
                releasedWithin: e.target.value as ReleasedWithinFilter,
              })
            }
            className="rounded-md border border-[var(--line)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
          >
            <option value="all">Any time</option>
            <option value="30d">Last 30d</option>
            <option value="90d">Last 90d</option>
            <option value="180d">Last 180d</option>
            <option value="365d">Last 365d</option>
          </select>
        </label>

        {/* Has score */}
        <label className="touch-target-44 inline-flex cursor-pointer items-center gap-1.5 text-[var(--mute)]">
          <input
            type="checkbox"
            checked={state.hasScore}
            onChange={(e) => onChange({ ...state, hasScore: e.target.checked })}
            className="h-3.5 w-3.5 accent-[var(--ink)]"
          />
          <span className="text-[var(--ink)]">Has score</span>
        </label>
      </div>
    </section>
  );
}
