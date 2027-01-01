"use client";

import { memo } from "react";
import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import { useCopyToClipboard } from "@/lib/hooks/useCopyToClipboard";
import { formatTokens } from "@/lib/pricing";
import {
  formatOpenWeightsInline,
  hasVerifiedBenchmarkScore,
  resolveBestFor,
} from "@/lib/model-display";
import { CompanyLogo } from "@/components/CompanyLogo";
import { PriceCell, type PriceDisplayMode } from "@/components/PriceCell";
import { BenchmarkList } from "@/components/BenchmarkList";
import { TermHint } from "@/components/TermHint";

interface ModelRowProps {
  model: ModelItem;
  showCompany?: boolean;
  nerdStats: boolean;
  priceMode?: PriceDisplayMode;
  isCompared: boolean;
  canAddCompare: boolean;
  onSelect: (slug: string) => void;
  onToggleCompare: (slug: string) => void;
  onNavigateModel?: (slug: string) => void;
}

export const ModelRow = memo(function ModelRow({
  model,
  showCompany = false,
  nerdStats,
  priceMode = "per-mtok",
  isCompared,
  canAddCompare,
  onSelect,
  onToggleCompare,
  onNavigateModel,
}: ModelRowProps) {
  const { copied, copy } = useCopyToClipboard(1500);
  const openWeightsLabel = formatOpenWeightsInline(model.openWeights, model.license);
  const hasScore = hasVerifiedBenchmarkScore(model);

  const handleNameClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Allow Cmd/Ctrl/Shift/Alt/middle-click to open the real /m/<slug> page natively.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onSelect(model.slug);
  };

  const handleRowDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, label, a, button")) {
      return;
    }
    e.stopPropagation();
    onNavigateModel?.(model.slug);
  };

  const handleNameDoubleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onNavigateModel?.(model.slug);
  };

  const handleCopyApiId = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!model.apiId) return;
    void copy(model.apiId);
  };

  return (
    <article
      onDoubleClick={handleRowDoubleClick}
      className="border-b border-[var(--line)] px-2 py-4 transition-colors hover:bg-[var(--surface)]/50 sm:px-3"
    >
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(220px,1.5fr)_minmax(170px,1.15fr)_88px_170px_172px] lg:items-center lg:gap-4">
        {/* Model name + API ID */}
        <div className="min-w-0 overflow-hidden">
          <div className="flex min-w-0 items-center gap-2">
            <CompanyLogo slug={model.companySlug} size={16} />
            <Link
              href={`/m/${model.slug}`}
              onClick={handleNameClick}
              onDoubleClick={handleNameDoubleClick}
              title="Click for quick preview · Double-click or Cmd/Ctrl+click for full page"
              className="font-display min-w-0 truncate text-left text-base font-semibold tracking-tight hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            >
              {model.name}
            </Link>
            {showCompany && (
              <span className="shrink-0 text-xs text-[var(--mute)]">{model.companyName}</span>
            )}
          </div>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 pl-6 text-xs text-[var(--mute)]">
            {model.apiId ? (
              <button
                type="button"
                onClick={handleCopyApiId}
                title={`Copy API ID: ${model.apiId}`}
                className="min-w-0 max-w-full truncate text-left font-mono hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
              >
                {copied ? "Copied!" : model.apiId}
              </button>
            ) : (
              <span className="font-mono">—</span>
            )}
            {openWeightsLabel && <span className="shrink-0">{openWeightsLabel}</span>}
            {!hasScore && (
              <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--mute)]">
                No score yet
              </span>
            )}
          </div>
        </div>

        {/* Best for */}
        <p className="min-w-0 text-sm leading-snug text-[var(--ink)]/90 lg:pr-2">
          {resolveBestFor(model)}
        </p>

        {/* Context */}
        <div className="flex items-baseline justify-between lg:block lg:text-right">
          <span className="text-xs text-[var(--mute)] lg:hidden">Context</span>
          <span className="font-mono text-[13px] tabular-nums">
            {formatTokens(model.contextTokens)}
          </span>
        </div>

        {/* Price In / Out */}
        <PriceCell
          inputPerMtok={model.inputPerMtok}
          outputPerMtok={model.outputPerMtok}
          cachedInputPerMtok={model.cachedInputPerMtok}
          displayMode={priceMode}
        />

        {/* Compare toggle & Full page link */}
        <div className="flex items-center justify-end gap-4 whitespace-nowrap">
          <label className="touch-target-44 inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--mute)] hover:text-[var(--ink)]">
            <input
              type="checkbox"
              checked={isCompared}
              disabled={!isCompared && !canAddCompare}
              onChange={() => onToggleCompare(model.slug)}
              aria-label={`Compare ${model.name}`}
              className="relative z-10 h-3.5 w-3.5 accent-[var(--ink)]"
            />
            <span>{isCompared ? "Comparing" : "Compare"}</span>
          </label>
          <Link
            href={`/m/${model.slug}`}
            className="touch-target-44 inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            Details &rarr;
          </Link>
        </div>
      </div>

      {nerdStats && (
        <div className="mt-3 space-y-2.5 border-t border-dashed border-[var(--line)] pt-2.5 pl-6">
          {(model.intelligenceIndex !== null && model.intelligenceIndex !== undefined) ||
          (model.speedTokensPerSec !== null && model.speedTokensPerSec !== undefined) ||
          (model.ttftSeconds !== null && model.ttftSeconds !== undefined) ? (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[var(--mute)]">
              {model.intelligenceIndex !== null && model.intelligenceIndex !== undefined && (
                <span>
                  Intelligence Index
                  <TermHint termId="intelligence-index" />:{" "}
                  <span className="font-mono text-[var(--ink)]">{model.intelligenceIndex}</span>
                </span>
              )}
              {model.speedTokensPerSec !== null && model.speedTokensPerSec !== undefined && (
                <span>
                  Speed
                  <TermHint termId="tokens-per-second" />:{" "}
                  <span className="font-mono text-[var(--ink)]">
                    {Math.round(model.speedTokensPerSec)} tok/s
                  </span>
                </span>
              )}
              {model.ttftSeconds !== null && model.ttftSeconds !== undefined && (
                <span>
                  TTFT
                  <TermHint termId="ttft" />:{" "}
                  <span className="font-mono text-[var(--ink)]">
                    {model.ttftSeconds.toFixed(2)}s
                  </span>
                </span>
              )}
            </div>
          ) : null}
          <BenchmarkList scores={model.scores} />
        </div>
      )}
    </article>
  );
});
