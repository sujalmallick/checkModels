"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MAX_COMPARE_MODELS } from "@/lib/compare-matrix";
import type { CompanyItem, CompanySlug, ModelItem, UsePickerPreset } from "@/lib/data/types";
import { getSafeExternalUrl } from "@/lib/model-display";
import {
  buildModelsCsv,
  buildPublicModelsExportJson,
  sortListModels,
  type ListSortMode,
} from "@/lib/list-export";
import { CompanyTabs } from "@/components/CompanyTabs";
import { ModelRow } from "@/components/ModelRow";
import { ModelToolsPillNav } from "@/components/ModelToolsPillNav";
import type { PriceDisplayMode } from "@/components/PriceCell";
import { SortDropdown } from "@/components/SortDropdown";
import { ExportDropdown } from "@/components/ExportDropdown";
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
  benchmarkCoverage?: { scored: number; total: number };
  onSelectCompany: (slug: CompanySlug | "all") => void;
  onSelectPreset: (query: string) => void;
  onToggleNerd: () => void;
  onSelectModel: (slug: string) => void;
  onToggleCompare: (slug: string) => void;
  onBackToOrbit?: () => void;
  onOpenAnalytics?: () => void;
  onPrefetchAnalytics?: () => void;
  onClearSearch?: () => void;
}

const MIN_QUALITY_OPTIONS: ReadonlyArray<{ value: number | null; label: string }> = [
  { value: null, label: "All" },
  { value: 40, label: "≥ 40" },
  { value: 50, label: "≥ 50" },
  { value: 60, label: "≥ 60" },
];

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
  benchmarkCoverage,
  onSelectCompany,
  onSelectPreset,
  onToggleNerd,
  onSelectModel,
  onToggleCompare,
  onBackToOrbit,
  onOpenAnalytics,
  onPrefetchAnalytics,
  onClearSearch,
}: ListViewProps) {
  const router = useRouter();
  const handleNavigateModel = useCallback(
    (slug: string) => {
      router.push(`/m/${slug}`);
    },
    [router],
  );
  const [sortMode, setSortMode] = useState<ListSortMode>("default");
  const [priceMode, setPriceMode] = useState<PriceDisplayMode>("per-mtok");
  const [minIntelligence, setMinIntelligence] = useState<number | null>(null);
  const hasIntelligence = models.some(
    (m) => typeof m.intelligenceIndex === "number" && Number.isFinite(m.intelligenceIndex),
  );
  const hasSpeed = models.some(
    (m) => typeof m.speedTokensPerSec === "number" && Number.isFinite(m.speedTokensPerSec),
  );
  const isSearching = searchQuery.trim().length > 0;
  const isAllLabs = activeCompany === "all";
  const company = isAllLabs
    ? null
    : (companies.find((c) => c.slug === activeCompany) ?? companies[0] ?? null);

  const effectiveSortMode = !hasSpeed && sortMode === "fastest" ? "default" : sortMode;

  const visibleModels = useMemo(() => {
    let scoped =
      isSearching || isAllLabs ? models : models.filter((m) => m.companySlug === activeCompany);
    if (hasIntelligence && minIntelligence !== null) {
      scoped = scoped.filter(
        (m) =>
          typeof m.intelligenceIndex === "number" &&
          Number.isFinite(m.intelligenceIndex) &&
          m.intelligenceIndex >= minIntelligence,
      );
    }
    return sortListModels(scoped, effectiveSortMode);
  }, [
    activeCompany,
    effectiveSortMode,
    hasIntelligence,
    isAllLabs,
    isSearching,
    minIntelligence,
    models,
  ]);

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
      <div className="flex flex-col items-stretch gap-2.5 pb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
        <ModelToolsPillNav
          onBackToList={onBackToOrbit}
          onOpenAnalytics={onOpenAnalytics}
          onPrefetchAnalytics={onPrefetchAnalytics}
          backLabel="Orbit"
        />
      </div>
      <div className="flex flex-col items-stretch gap-3 pb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
        <UsePicker presets={presets} activeQuery={searchQuery} onSelect={onSelectPreset} />
        <div className="self-start sm:self-auto">
          <NerdToggle enabled={nerdStats} onToggle={onToggleNerd} />
        </div>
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
            {benchmarkCoverage && benchmarkCoverage.total > 0 && (
              <Link
                href="/benchmarks"
                className="rounded-full border border-[var(--line)] bg-[var(--paper)]/60 px-2.5 py-0.5 text-[11px] font-medium text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
              >
                Benchmarks for {benchmarkCoverage.scored} of {benchmarkCoverage.total} models
              </Link>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--mute)]">
            Every active model across all tracked AI labs—sort by cost, context, or release date
            {hasSpeed ? ", or speed" : ""}.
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
                <Link href={`/c/${company.slug}`} className="hover:underline">
                  {company.name}
                </Link>
              </h2>
              <span className="text-xs text-[var(--mute)]">
                {visibleModels.length} {visibleModels.length === 1 ? "model" : "models"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <Link
                href={`/c/${company.slug}`}
                className="font-medium text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
              >
                Lab page &rarr;
              </Link>
              {(() => {
                const safeWebsite = getSafeExternalUrl(company.website);
                return safeWebsite ? (
                  <a
                    href={safeWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
                  >
                    Official site &rarr;
                  </a>
                ) : (
                  <span className="text-[var(--mute)]">Official site</span>
                );
              })()}
            </div>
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] py-3 text-xs text-[var(--mute)]">
          <p>
            Showing {visibleModels.length} matching{" "}
            {visibleModels.length === 1 ? "model" : "models"} across all companies
          </p>
          {benchmarkCoverage && benchmarkCoverage.total > 0 && (
            <Link
              href="/benchmarks"
              className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
            >
              Benchmarks for {benchmarkCoverage.scored} of {benchmarkCoverage.total} models
            </Link>
          )}
        </div>
      )}

      {/* Sort, Quality Floor & Export toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] py-3">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
              Sort
            </span>
            <SortDropdown
              value={effectiveSortMode}
              onChange={setSortMode}
              hideFastest={!hasSpeed}
            />
          </div>

          {hasIntelligence ? (
            <div
              role="group"
              aria-label="Minimum Intelligence Index"
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                Min II
              </span>
              {MIN_QUALITY_OPTIONS.map((opt) => {
                const active = minIntelligence === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMinIntelligence(opt.value)}
                    className={`min-h-[30px] rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                      active
                        ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          ) : null}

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

        <ExportDropdown
          disabled={visibleModels.length === 0}
          onExportCsv={handleExportCsv}
          onExportJson={handleExportJson}
        />
      </div>

      {/* Column headers */}
      <div className="hidden border-b border-[var(--line)] px-2 py-2.5 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)] lg:grid lg:grid-cols-[minmax(220px,1.5fr)_minmax(170px,1.15fr)_88px_170px_172px] lg:items-center lg:gap-4 sm:px-3">
        <span className="whitespace-nowrap">Model &amp; API ID</span>
        <span className="whitespace-nowrap">Best for</span>
        <span className="inline-flex items-center justify-end whitespace-nowrap text-right">
          Context
          <TermHint termId="context-window" />
        </span>
        <span className="inline-flex items-center whitespace-nowrap">
          {priceMode === "per-10k-chats" ? (
            "Est. 10K chats"
          ) : (
            <>
              In / Out (1M)
              <TermHint termId="input-vs-output-price" />
            </>
          )}
        </span>
        <span className="whitespace-nowrap text-right">Compare</span>
      </div>

      {visibleModels.length === 0 ? (
        <div className="space-y-3 py-12 text-center">
          <p className="text-sm text-[var(--mute)]">No models match your current filter.</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {minIntelligence !== null && (
              <button
                type="button"
                onClick={() => setMinIntelligence(null)}
                className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--line)] px-3 text-xs text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
              >
                Reset Min II filter
              </button>
            )}
            {isSearching && onClearSearch && (
              <>
                {presets.slice(0, 3).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectPreset(preset.query)}
                    className="inline-flex min-h-[36px] items-center rounded-full border border-dashed border-[var(--line)] px-3 text-xs text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
                  >
                    Try {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--line)] px-4 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                >
                  Clear search
                </button>
              </>
            )}
          </div>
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
              canAddCompare={compareSlugs.length < MAX_COMPARE_MODELS}
              onSelect={onSelectModel}
              onToggleCompare={onToggleCompare}
              onNavigateModel={handleNavigateModel}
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
        <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-4 text-xs text-[var(--mute)]">
          <span data-testid="list-last-updated" className="font-mono">
            {lastUpdatedLabel}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <span>Pricing: official provider pages</span>
            <span aria-hidden="true">·</span>
            <span>
              Benchmarks:{" "}
              <Link
                href="/benchmarks"
                className="underline decoration-[var(--line)] underline-offset-2 hover:text-[var(--ink)]"
              >
                Independent &amp; lab releases
              </Link>
            </span>
            <span aria-hidden="true">·</span>
            <Link
              href="/changelog"
              className="underline decoration-[var(--line)] underline-offset-2 hover:text-[var(--ink)]"
            >
              Changelog
            </Link>
          </span>
        </div>
      )}
    </div>
  );
}
