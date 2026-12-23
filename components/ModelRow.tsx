"use client";

import { useState } from "react";
import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import { formatTokens } from "@/lib/pricing";
import { CompanyLogo } from "@/components/CompanyLogo";
import { PriceCell } from "@/components/PriceCell";
import { BenchmarkList } from "@/components/BenchmarkList";
import { TermHint } from "@/components/TermHint";

interface ModelRowProps {
  model: ModelItem;
  showCompany?: boolean;
  nerdStats: boolean;
  isCompared: boolean;
  canAddCompare: boolean;
  onSelect: (slug: string) => void;
  onToggleCompare: (slug: string) => void;
}

export function ModelRow({
  model,
  showCompany = false,
  nerdStats,
  isCompared,
  canAddCompare,
  onSelect,
  onToggleCompare,
}: ModelRowProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyApiId = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!model.apiId) return;
    void navigator.clipboard?.writeText(model.apiId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <article className="border-b border-[var(--line)] px-2 py-4 transition-colors hover:bg-[var(--surface)]/50 sm:px-3">
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.45fr)_130px_185px_162px] md:items-center md:gap-4">
        {/* Model name + API ID */}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CompanyLogo slug={model.companySlug} size={16} />
            <button
              type="button"
              onClick={() => onSelect(model.slug)}
              className="font-display truncate text-left text-base font-semibold tracking-tight hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            >
              {model.name}
            </button>
            {showCompany && <span className="text-xs text-[var(--mute)]">{model.companyName}</span>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-6 text-xs text-[var(--mute)]">
            {model.apiId ? (
              <button
                type="button"
                onClick={handleCopyApiId}
                title="Copy API ID"
                className="font-mono hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
              >
                {copied ? "Copied!" : model.apiId}
              </button>
            ) : (
              <span className="font-mono">—</span>
            )}
            {model.openWeights && (
              <span>Open weights{model.license ? ` (${model.license})` : ""}</span>
            )}
          </div>
        </div>

        {/* Best for */}
        <p className="text-sm text-[var(--ink)]/90 sm:pr-2">{model.bestFor}</p>

        {/* Context */}
        <div className="flex items-baseline justify-between md:block md:text-right">
          <span className="text-xs text-[var(--mute)] md:hidden">Context</span>
          <span className="font-mono text-[13px] tabular-nums">
            {formatTokens(model.contextTokens)}
          </span>
        </div>

        {/* Price In / Out */}
        <PriceCell inputPerMtok={model.inputPerMtok} outputPerMtok={model.outputPerMtok} />

        {/* Compare toggle & Full page link */}
        <div className="flex items-center justify-end gap-3">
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
