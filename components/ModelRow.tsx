"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ModelItem } from "@/lib/data/types";
import { formatTokens } from "@/lib/pricing";
import { formatOpenWeightsInline, resolveBestFor } from "@/lib/model-display";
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
}

export function ModelRow({
  model,
  showCompany = false,
  nerdStats,
  priceMode = "per-mtok",
  isCompared,
  canAddCompare,
  onSelect,
  onToggleCompare,
}: ModelRowProps) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const clickTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearClickTimer = () => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  };

  useEffect(
    () => () => {
      clearClickTimer();
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const handleNameClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    clearClickTimer();
    if (e.detail === 0) {
      onSelect(model.slug);
      return;
    }
    if (e.detail >= 2) {
      return;
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      onSelect(model.slug);
    }, 180);
  };

  const handleNameDoubleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    clearClickTimer();
    e.stopPropagation();
    router.push(`/m/${model.slug}`);
  };

  const handleRowDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, label, a, button")) {
      return;
    }
    clearClickTimer();
    e.stopPropagation();
    router.push(`/m/${model.slug}`);
  };

  const handleCopyApiId = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!model.apiId) return;
    try {
      await navigator.clipboard.writeText(model.apiId);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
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
            <button
              type="button"
              onClick={handleNameClick}
              onDoubleClick={handleNameDoubleClick}
              title="Click for quick preview · Double-click for full page"
              className="font-display min-w-0 truncate text-left text-base font-semibold tracking-tight hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            >
              {model.name}
            </button>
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
            {formatOpenWeightsInline(model.openWeights, model.license) && (
              <span className="shrink-0">
                {formatOpenWeightsInline(model.openWeights, model.license)}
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
        <div className="flex items-center justify-end gap-2.5 whitespace-nowrap">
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
            className="touch-target-44 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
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
}
