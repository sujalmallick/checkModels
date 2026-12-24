"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { CompanyItem, CompanySlug, ModelItem, UsePickerPreset } from "@/lib/data/types";
import {
  buildModelsCsv,
  buildPublicModelsExportJson,
  sortListModels,
  type ListSortMode,
} from "@/lib/list-export";
import { CompanyTabs } from "@/components/CompanyTabs";
import { ModelRow } from "@/components/ModelRow";
import type { PriceDisplayMode } from "@/components/PriceCell";
import { SortDropdown } from "@/components/SortDropdown";
import { UsePicker } from "@/components/UsePicker";
import { NerdToggle } from "@/components/NerdToggle";
import { TermHint } from "@/components/TermHint";

interface ListViewProps {
  companies: CompanyItem[];
  models: ModelItem[];
  allModelsCount: number;
  activeCompany: CompanySlug | "all";
  searchQuery: string;
  nerdStats: boolean;
  compareSlugs: string[];
  presets: UsePickerPreset[];
  lastUpdatedLabel?: string;
  onSelectCompany: (slug: CompanySlug | "all") => void;
  onSelectPreset: (query: string) => void;
  onToggleNerd: () => void;
  onSelectModel: (slug: string) => void;
  onToggleCompare: (slug: string) => void;
  onBackToOrbit?: () => void;
  onOpenAnalytics?: () => void;
  onClearSearch?: () => void;
}

function triggerFileDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  onClearSearch,
}: ListViewProps) {
  const [sortMode, setSortMode] = useState<ListSortMode>("default");
  const [priceMode, setPriceMode] = useState<PriceDisplayMode>("per-mtok");
  const isSearching = searchQuery.trim().length > 0;
  const isAllLabs = activeCompany === "all";
  const company = isAllLabs
    ? null
    : (companies.find((c) => c.slug === activeCompany) ?? companies[0] ?? null);

  const visibleModels = useMemo(() => {
    const scoped =
      isSearching || isAllLabs ? models : models.filter((m) => m.companySlug === activeCompany);
    return sortListModels(scoped, sortMode);
  }, [activeCompany, isAllLabs, isSearching, models, sortMode]);

  const exportPrefix = isSearching
    ? "search"
    : activeCompany.replace(/[^a-z0-9_-]/gi, "-").toLowerCase() || "models";

  const handleExportCsv = () => {
    const csv = buildModelsCsv(visibleModels);
    triggerFileDownload(csv, `checkmodels-${exportPrefix}.csv`, "text/csv;charset=utf-8");
  };

  const handleExportJson = () => {
    const json = buildPublicModelsExportJson(visibleModels);
    triggerFileDownload(json, `checkmodels-${exportPrefix}.json`, "application/json;charset=utf-8");
  };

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
        </div>
        <nav
          aria-label="Model tools"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface)]/80 p-1"
        >
          <Link
            href="/use/coding-agents"
            className="touch-target-44 inline-flex min-h-[34px] items-center rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--mute)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
          >
            Model Picker
          </Link>
          <Link
            href="/glossary"
            className="touch-target-44 inline-flex min-h-[34px] items-center rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--mute)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
          >
            Glossary
          </Link>
          {onOpenAnalytics && (
            <>
              <span aria-hidden="true" className="h-3.5 w-px bg-[var(--line)]" />
              <button
                type="button"
                onClick={onOpenAnalytics}
                className="touch-target-44 inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--mute)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
              >
                <svg
                  aria-hidden="true"
                  width="13"
                  height="13"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                >
                  <path d="M3.5 13V9.5M8 13V3.5M12.5 13V6.5" />
                </svg>
                <span>Analytics</span>
              </button>
            </>
          )}
        </nav>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4">
        <UsePicker presets={presets} activeQuery={searchQuery} onSelect={onSelectPreset} />
        <NerdToggle enabled={nerdStats} onToggle={onToggleNerd} />
      </div>

      {!isSearching && (
        <CompanyTabs companies={companies} activeSlug={activeCompany} onSelect={onSelectCompany} />
      )}

      {!isSearching && isAllLabs && (
        <section
          aria-labelledby="heading-all-labs"
          className="my-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 id="heading-all-labs" className="font-display text-xl font-semibold sm:text-2xl">
                All Labs
              </h2>
              <span className="text-xs text-[var(--mute)]">
                {visibleModels.length} {visibleModels.length === 1 ? "model" : "models"} across{" "}
                {companies.length} {companies.length === 1 ? "lab" : "labs"}
              </span>
            </div>
          </div>
          <p className="mt-1 text-sm text-[var(--mute)]">
            Every active model across all tracked AI labs—sort by cost, speed, context, or release
            date.
          </p>
        </section>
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

      {/* Sort & Export toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] py-3">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
              Sort
            </span>
            <SortDropdown value={sortMode} onChange={setSortMode} />
          </div>

          <div
            role="group"
            aria-label="Price display unit"
            className="flex items-center gap-2 text-xs"
          >
            <button
              type="button"
              aria-pressed={priceMode === "per-mtok"}
              onClick={() => setPriceMode("per-mtok")}
              className={`transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                priceMode === "per-mtok"
                  ? "font-medium text-[var(--ink)]"
                  : "text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              $/1M
            </button>
            <span aria-hidden="true" className="h-3 w-px bg-[var(--line)]" />
            <button
              type="button"
              aria-pressed={priceMode === "per-10k-chats"}
              onClick={() => setPriceMode("per-10k-chats")}
              className={`transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                priceMode === "per-10k-chats"
                  ? "font-medium text-[var(--ink)]"
                  : "text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              10K chats
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={visibleModels.length === 0}
            onClick={handleExportCsv}
            className="touch-target-44 inline-flex h-9 min-h-[36px] items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-medium leading-none text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Export CSV
          </button>
          <button
            type="button"
            disabled={visibleModels.length === 0}
            onClick={handleExportJson}
            className="touch-target-44 inline-flex h-9 min-h-[36px] items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-medium leading-none text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Export JSON
          </button>
        </div>
      </div>

      {/* Column headers */}
      <div className="hidden border-b border-[var(--line)] px-2 py-2.5 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)] md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.45fr)_130px_185px_162px] md:items-center md:gap-4 sm:px-3">
        <span>Model &amp; API ID</span>
        <span>Best for</span>
        <span className="whitespace-nowrap text-right">
          Context window
          <TermHint termId="context-window" />
        </span>
        <span className="whitespace-nowrap">
          {priceMode === "per-10k-chats" ? (
            "Est. 10K chats"
          ) : (
            <>
              Input / Output (1M)
              <TermHint termId="input-vs-output-price" />
            </>
          )}
        </span>
        <span className="text-right">Compare</span>
      </div>

      {visibleModels.length === 0 ? (
        <div className="space-y-3 py-12 text-center">
          <p className="text-sm text-[var(--mute)]">No models match your current filter.</p>
          {isSearching && onClearSearch && (
            <button
              type="button"
              onClick={onClearSearch}
              className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--line)] px-4 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            >
              Clear search
            </button>
          )}
        </div>
      ) : (
        <div>
          {visibleModels.map((model) => (
            <ModelRow
              key={model.slug}
              model={model}
              showCompany={isSearching || isAllLabs}
              nerdStats={nerdStats}
              priceMode={priceMode}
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

      {lastUpdatedLabel && (
        <div className="mt-8 flex items-center justify-between border-t border-[var(--line)] pt-4 text-xs text-[var(--mute)]">
          <span data-testid="list-last-updated" className="font-mono">
            {lastUpdatedLabel}
          </span>
        </div>
      )}
    </div>
  );
}
