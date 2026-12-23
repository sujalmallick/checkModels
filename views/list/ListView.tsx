"use client";

import Link from "next/link";
import type { CompanyItem, CompanySlug, ModelItem, UsePickerPreset } from "@/lib/data/types";
import { CompanyTabs } from "@/components/CompanyTabs";
import { ModelRow } from "@/components/ModelRow";
import { UsePicker } from "@/components/UsePicker";
import { NerdToggle } from "@/components/NerdToggle";
import { TermHint } from "@/components/TermHint";

interface ListViewProps {
  companies: CompanyItem[];
  models: ModelItem[];
  allModelsCount: number;
  activeCompany: CompanySlug;
  searchQuery: string;
  nerdStats: boolean;
  compareSlugs: string[];
  presets: UsePickerPreset[];
  lastUpdatedLabel?: string;
  onSelectCompany: (slug: CompanySlug) => void;
  onSelectPreset: (query: string) => void;
  onToggleNerd: () => void;
  onSelectModel: (slug: string) => void;
  onToggleCompare: (slug: string) => void;
  onBackToOrbit?: () => void;
  onOpenAnalytics?: () => void;
}

export function ListView({
  companies,
  models,
  activeCompany,
  searchQuery,
  nerdStats,
  compareSlugs,
  presets,
  lastUpdatedLabel,
  onSelectCompany,
  onSelectPreset,
  onToggleNerd,
  onSelectModel,
  onToggleCompare,
  onBackToOrbit,
  onOpenAnalytics,
}: ListViewProps) {
  const isSearching = searchQuery.trim().length > 0;
  const company = companies.find((c) => c.slug === activeCompany) ?? companies[0];
  const visibleModels = isSearching
    ? models
    : models.filter((m) => m.companySlug === activeCompany);

  return (
    <div className="mx-auto w-full max-w-5xl px-3 pb-24 pt-5 sm:px-6 sm:pt-6">
      <h1 className="sr-only">AI Model List</h1>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
        <div className="flex flex-wrap items-center gap-3">
          {onBackToOrbit ? (
            <button
              type="button"
              onClick={onBackToOrbit}
              className="touch-target-44 text-xs text-[var(--mute)] transition-colors hover:text-[var(--ink)]"
            >
              &larr; Back to Orbit
            </button>
          ) : null}
          {lastUpdatedLabel && (
            <span
              data-testid="list-last-updated"
              className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-0.5 font-mono text-xs text-[var(--mute)]"
            >
              {lastUpdatedLabel}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/use/coding-agents"
            className="touch-target-44 inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            Model Picker
          </Link>
          <Link
            href="/glossary"
            className="touch-target-44 inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            Glossary
          </Link>
          {onOpenAnalytics && (
            <button
              type="button"
              onClick={onOpenAnalytics}
              className="touch-target-44 inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
            >
              Analytics
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4">
        <UsePicker presets={presets} activeQuery={searchQuery} onSelect={onSelectPreset} />
        <NerdToggle enabled={nerdStats} onToggle={onToggleNerd} />
      </div>

      {!isSearching && (
        <CompanyTabs companies={companies} activeSlug={activeCompany} onSelect={onSelectCompany} />
      )}

      {!isSearching && company && (
        <section
          aria-labelledby={`heading-${company.slug}`}
          className="my-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2
                id={`heading-${company.slug}`}
                className="font-display text-xl font-semibold sm:text-2xl"
              >
                {company.name}
              </h2>
              <span className="text-xs text-[var(--mute)]">
                {visibleModels.length} {visibleModels.length === 1 ? "model" : "models"}
              </span>
            </div>
            <a
              href={company.website}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
            >
              Official site &rarr;
            </a>
          </div>
          <p className="mt-1 text-sm text-[var(--mute)]">{company.blurb}</p>
          {company.guide && (
            <p className="mt-3 border-t border-[var(--line)] pt-3 text-xs leading-relaxed text-[var(--ink)]/90 sm:text-sm">
              <span className="mr-1.5 font-medium uppercase tracking-wider text-[var(--mute)]">
                Guide:
              </span>
              {company.guide}
            </p>
          )}
        </section>
      )}

      {isSearching && (
        <p className="border-b border-[var(--line)] py-3 text-xs text-[var(--mute)]">
          Showing {visibleModels.length} matching {visibleModels.length === 1 ? "model" : "models"}{" "}
          across all companies
        </p>
      )}

      {/* Column headers */}
      <div className="hidden border-b border-[var(--line)] px-2 py-2.5 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)] md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.45fr)_130px_185px_162px] md:items-center md:gap-4 sm:px-3">
        <span>Model &amp; API ID</span>
        <span>Best for</span>
        <span className="whitespace-nowrap text-right">
          Context window
          <TermHint termId="context-window" />
        </span>
        <span className="whitespace-nowrap">
          Input / Output (1M)
          <TermHint termId="input-vs-output-price" />
        </span>
        <span className="text-right">Compare</span>
      </div>

      {visibleModels.length === 0 ? (
        <p className="py-12 text-center text-sm text-[var(--mute)]">
          No models match your current filter.
        </p>
      ) : (
        <div>
          {visibleModels.map((model) => (
            <ModelRow
              key={model.slug}
              model={model}
              showCompany={isSearching}
              nerdStats={nerdStats}
              isCompared={compareSlugs.includes(model.slug)}
              canAddCompare={compareSlugs.length < 3}
              onSelect={onSelectModel}
              onToggleCompare={onToggleCompare}
            />
          ))}
        </div>
      )}

      {nerdStats && (
        <aside className="mt-8 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 text-xs text-[var(--mute)]">
          <p className="font-medium text-[var(--ink)]">Pricing &amp; benchmark notes</p>
          <ul className="mt-2 space-y-1.5 leading-relaxed">
            <li>
              <strong className="text-[var(--ink)]">Tokens:</strong> About 0.75 of a word each
              (1,000 tokens is roughly 750 words).
            </li>
            <li>
              <strong className="text-[var(--ink)]">Blended price (3:1):</strong>{" "}
              <code className="font-mono">(3 × input + output) / 4</code> per 1 million tokens.
            </li>
            <li>
              <strong className="text-[var(--ink)]">Lab-reported vs Independent:</strong> Lab scores
              come from the model creator&apos;s release post; independent scores come from
              third-party evaluations. They are never mixed.
            </li>
            <li>
              <strong className="text-[var(--ink)]">Missing values (—):</strong> Unpublished prices,
              parameter counts, or scores remain null and are never guessed.
            </li>
          </ul>
        </aside>
      )}
    </div>
  );
}
