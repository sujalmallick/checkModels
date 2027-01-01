"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ModelItem } from "@/lib/data/types";
import {
  WORKLOAD_PRESETS,
  estimateWorkloadCost,
  parseWorkloadParamsFromSearchParams,
  serializeWorkloadParamsToSearchParams,
  type WorkloadParams,
} from "@/lib/calculator";
import {
  MAX_COMPARE_MODELS,
  alignBenchmarks,
  findWinnerIndexes,
  formatCompareMarkdown,
  summarizeModelDelta,
} from "@/lib/compare-matrix";
import { useCopyToClipboard } from "@/lib/hooks/useCopyToClipboard";
import {
  computeBlendedPrice,
  formatPrice,
  formatTokenPricePair,
  formatTokens,
  hasPublishedTokenPrice,
} from "@/lib/pricing";
import { formatAccessLabel, hasVerifiedBenchmarkScore, resolveBestFor } from "@/lib/model-display";
import { CompanyLogo } from "@/components/CompanyLogo";
import { TermHint } from "@/components/TermHint";
import { WorkloadCostCalculator } from "@/components/WorkloadCostCalculator";

interface ComparePageClientProps {
  models: ModelItem[];
  initialSelectedSlugs?: string[];
}

const DEFAULT_PICKER_LIMIT = 24;

export function ComparePageClient({ models, initialSelectedSlugs }: ComparePageClientProps) {
  const searchParams = useSearchParams();
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(() => {
    if (initialSelectedSlugs && initialSelectedSlugs.length > 0) {
      return initialSelectedSlugs
        .filter((s) => models.some((m) => m.slug === s))
        .slice(0, MAX_COMPARE_MODELS);
    }
    const raw = searchParams.get("models") ?? searchParams.get("compare");
    if (!raw) return [];
    return Array.from(
      new Set(
        raw
          .split(",")
          .map((s) => s.trim())
          .filter((s) => models.some((m) => m.slug === s)),
      ),
    ).slice(0, MAX_COMPARE_MODELS);
  });
  const [workloadParams, setWorkloadParams] = useState<WorkloadParams>(() => {
    const parsed = parseWorkloadParamsFromSearchParams(searchParams);
    return (
      parsed ?? {
        inputTokensPerReq: WORKLOAD_PRESETS.chat.inputTokensPerReq,
        outputTokensPerReq: WORKLOAD_PRESETS.chat.outputTokensPerReq,
        requestsPerDay: WORKLOAD_PRESETS.chat.requestsPerDay,
        cacheHitRatio: WORKLOAD_PRESETS.chat.cacheHitRatio,
        reasoningTokenMultiplier: 0,
        cacheWriteMultiplier: 1,
        batchDiscount: false,
      }
    );
  });
  const [query, setQuery] = useState("");
  const [companyFilter, setCompanyFilter] = useState<string>("all");
  const [showAllPicker, setShowAllPicker] = useState(false);
  const { copiedKey, copy } = useCopyToClipboard(1800);

  const companies = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of models) {
      if (!map.has(m.companySlug)) map.set(m.companySlug, m.companyName);
    }
    return Array.from(map.entries())
      .map(([slug, name]) => ({ slug, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [models]);

  const matchingModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (companyFilter !== "all" && m.companySlug !== companyFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.companyName.toLowerCase().includes(q) ||
        (m.apiId && m.apiId.toLowerCase().includes(q))
      );
    });
  }, [models, query, companyFilter]);

  const isPickerFiltered = Boolean(query.trim()) || companyFilter !== "all";
  const filteredModels =
    isPickerFiltered || showAllPicker
      ? matchingModels
      : matchingModels.slice(0, DEFAULT_PICKER_LIMIT);
  const hiddenCount = matchingModels.length - filteredModels.length;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (selectedSlugs.length > 0) params.set("models", selectedSlugs.join(","));
      serializeWorkloadParamsToSearchParams(workloadParams, params);
      const qs = params.toString();
      const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
      window.history.replaceState(null, "", nextUrl);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [selectedSlugs, workloadParams]);

  const selectedModels = useMemo(
    () =>
      selectedSlugs
        .map((slug) => models.find((m) => m.slug === slug))
        .filter((m): m is ModelItem => Boolean(m)),
    [models, selectedSlugs],
  );

  const hasIntelligence = useMemo(
    () =>
      models.some(
        (m) => typeof m.intelligenceIndex === "number" && Number.isFinite(m.intelligenceIndex),
      ),
    [models],
  );
  const hasSpeed = useMemo(
    () =>
      models.some(
        (m) => typeof m.speedTokensPerSec === "number" && Number.isFinite(m.speedTokensPerSec),
      ),
    [models],
  );
  const hasTtft = useMemo(
    () => models.some((m) => typeof m.ttftSeconds === "number" && Number.isFinite(m.ttftSeconds)),
    [models],
  );

  const blendedPrices = useMemo(
    () => selectedModels.map((m) => computeBlendedPrice(m.inputPerMtok, m.outputPerMtok)),
    [selectedModels],
  );

  const monthlyEstimates = useMemo(
    () =>
      selectedModels.map((m) => {
        const est = estimateWorkloadCost(m, workloadParams);
        return est.hasPricing ? est.monthlyUsd : null;
      }),
    [selectedModels, workloadParams],
  );

  const winners = useMemo(
    () => ({
      blended: findWinnerIndexes(blendedPrices, "min"),
      cached: findWinnerIndexes(
        selectedModels.map((m) =>
          hasPublishedTokenPrice(m.inputPerMtok, m.outputPerMtok) ? m.cachedInputPerMtok : null,
        ),
        "min",
      ),
      context: findWinnerIndexes(
        selectedModels.map((m) => m.contextTokens),
        "max",
      ),
      maxOutput: findWinnerIndexes(
        selectedModels.map((m) => m.maxOutputTokens),
        "max",
      ),
      intelligence: findWinnerIndexes(
        selectedModels.map((m) => m.intelligenceIndex),
        "max",
      ),
      speed: findWinnerIndexes(
        selectedModels.map((m) => m.speedTokensPerSec),
        "max",
      ),
      ttft: findWinnerIndexes(
        selectedModels.map((m) => m.ttftSeconds),
        "min",
      ),
    }),
    [blendedPrices, selectedModels],
  );

  const alignedBenchmarks = useMemo(() => alignBenchmarks(selectedModels), [selectedModels]);
  const displayedBenchmarks = useMemo(
    () =>
      alignedBenchmarks.filter((b) => {
        if (hasSpeed && /^artificial analysis\s+output\s+speed$/i.test(b.label)) return false;
        if (
          hasTtft &&
          /^artificial analysis\s+(?:time\s+to\s+first\s+token|ttft)$/i.test(b.label)
        ) {
          return false;
        }
        return true;
      }),
    [alignedBenchmarks, hasSpeed, hasTtft],
  );
  const hasAaIndexInDisplayed = useMemo(
    () =>
      displayedBenchmarks.some((b) =>
        /^artificial analysis(?:\s+intelligence)?\s+index$/i.test(b.label),
      ),
    [displayedBenchmarks],
  );
  const showFallbackIntelligenceRow = hasIntelligence && !hasAaIndexInDisplayed;

  const baselineModel = selectedModels[0] ?? null;

  const toggleSlug = useCallback((slug: string) => {
    setSelectedSlugs((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= MAX_COMPARE_MODELS) return prev;
      return [...prev, slug];
    });
  }, []);

  const handleCopyLink = () => {
    void copy(window.location.href, "link");
  };

  const handleCopyMarkdown = () => {
    const md = formatCompareMarkdown(selectedModels, { monthlyEstimates });
    if (!md) return;
    void copy(md, "markdown");
  };

  const winClass = (list: number[], idx: number) =>
    list.includes(idx) ? "font-semibold text-emerald-300" : "";
  const winBadge = (list: number[], idx: number) =>
    list.includes(idx) ? (
      <span className="ml-1.5 inline-block rounded border border-emerald-500/40 bg-emerald-500/10 px-1 py-0.5 align-middle font-sans text-[9px] font-semibold uppercase tracking-wide text-emerald-300">
        Best
      </span>
    ) : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] pb-6">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Compare models ({selectedModels.length}/{MAX_COMPARE_MODELS})
          </h1>
          <p className="mt-1 text-sm text-[var(--mute)]">
            Pick up to {MAX_COMPARE_MODELS} models side by side. Winning values are marked{" "}
            <span className="text-emerald-300">Best</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedModels.length > 0 && (
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs font-medium hover:border-[var(--ink)]"
            >
              {copiedKey === "markdown" ? "Markdown copied ✓" : "Copy Markdown"}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyLink}
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs font-medium hover:border-[var(--ink)]"
          >
            {copiedKey === "link" ? "Link copied ✓" : "Copy share link"}
          </button>
        </div>
      </div>

      {/* Model picker */}
      <section aria-label="Select models to compare" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            Search and choose up to {MAX_COMPARE_MODELS} models
          </p>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              aria-label="Filter models by lab"
              className="min-h-[36px] rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none"
            >
              <option value="all">All labs ({models.length})</option>
              {companies.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models or providers..."
              aria-label="Search models to compare"
              className="min-h-[36px] w-full max-w-xs rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--mute)] focus:border-[var(--ink)] focus:outline-none sm:w-64"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {filteredModels.map((m) => {
            const active = selectedSlugs.includes(m.slug);
            const disabled = !active && selectedSlugs.length >= MAX_COMPARE_MODELS;
            return (
              <button
                key={m.slug}
                type="button"
                disabled={disabled}
                title={
                  disabled
                    ? `Limit reached (${MAX_COMPARE_MODELS}/${MAX_COMPARE_MODELS}). Remove a selected model to add ${m.name}.`
                    : undefined
                }
                onClick={() => toggleSlug(m.slug)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  active
                    ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
                }`}
              >
                <CompanyLogo slug={m.companySlug} size={13} />
                <span>{m.name}</span>
              </button>
            );
          })}
        </div>
        {selectedSlugs.length >= MAX_COMPARE_MODELS && (
          <p className="text-xs text-[var(--mute)]">
            {MAX_COMPARE_MODELS}/{MAX_COMPARE_MODELS} models selected — remove one in the table or
            picker above to compare another.
          </p>
        )}
        {hiddenCount > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--mute)]">
            <span>
              Showing {filteredModels.length} of {matchingModels.length} models
            </span>
            <button
              type="button"
              onClick={() => setShowAllPicker(true)}
              className="font-medium text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
            >
              Show all {matchingModels.length} models
            </button>
          </div>
        )}
        {!isPickerFiltered && showAllPicker && matchingModels.length > DEFAULT_PICKER_LIMIT && (
          <button
            type="button"
            onClick={() => setShowAllPicker(false)}
            className="text-xs font-medium text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
          >
            Show fewer models
          </button>
        )}
        {isPickerFiltered && matchingModels.length === 0 && (
          <p className="text-xs text-[var(--mute)]">
            No models match your current lab or search filter.
          </p>
        )}
      </section>

      {/* Comparison table */}
      {selectedModels.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-6 py-12 text-center">
          <p className="font-display text-base font-medium text-[var(--ink)]">
            No models selected yet
          </p>
          <p className="mt-1 text-sm text-[var(--mute)]">
            Search, filter by lab, or pick up to {MAX_COMPARE_MODELS} models above to compare
            pricing, context window, and benchmarks side by side.
          </p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line)]">
                  <th className="py-3 pr-4 align-top text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                    Metric
                  </th>
                  {selectedModels.map((m, idx) => {
                    const deltas =
                      idx > 0 && baselineModel ? summarizeModelDelta(baselineModel, m) : [];
                    return (
                      <th key={m.slug} className="min-w-[180px] py-3 pr-4 align-top">
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            href={`/m/${m.slug}`}
                            className="font-display inline-flex items-center gap-2 text-base font-semibold hover:underline"
                          >
                            <CompanyLogo slug={m.companySlug} size={16} />
                            <span>{m.name}</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => toggleSlug(m.slug)}
                            aria-label={`Remove ${m.name} from comparison`}
                            className="touch-target-44 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--line)] text-xs text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                          >
                            &times;
                          </button>
                        </div>
                        {idx === 0 && selectedModels.length > 1 && (
                          <p className="mt-1 pl-6 text-[11px] font-normal text-[var(--mute)]">
                            Baseline
                          </p>
                        )}
                        {deltas.length > 0 && (
                          <p className="mt-1 pl-6 text-[11px] font-normal text-[var(--mute)]">
                            {deltas.join(" · ")}
                          </p>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">Company</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4">
                      {m.companyName}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">API ID</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono text-xs">
                      <span>{m.apiId ?? "—"}</span>
                      {m.status && m.status !== "active" && (
                        <span className="ml-1.5 text-[var(--mute)]">({m.status})</span>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Input / Output (1M)
                    <TermHint termId="input-vs-output-price" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono tabular-nums">
                      {formatTokenPricePair(m.inputPerMtok, m.outputPerMtok)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Cached input (1M)
                    <TermHint termId="prompt-caching" />
                  </td>
                  {selectedModels.map((m, idx) => (
                    <td
                      key={m.slug}
                      className={`py-3 pr-4 font-mono tabular-nums ${winClass(winners.cached, idx)}`}
                    >
                      {hasPublishedTokenPrice(m.inputPerMtok, m.outputPerMtok)
                        ? formatPrice(m.cachedInputPerMtok)
                        : "—"}
                      {winBadge(winners.cached, idx)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Blended (3:1)
                    <TermHint termId="blended-price" />
                  </td>
                  {selectedModels.map((m, idx) => (
                    <td
                      key={m.slug}
                      className={`py-3 pr-4 font-mono tabular-nums ${winClass(winners.blended, idx)}`}
                    >
                      {formatPrice(blendedPrices[idx] ?? null)}
                      {winBadge(winners.blended, idx)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Context window
                    <TermHint termId="context-window" />
                  </td>
                  {selectedModels.map((m, idx) => (
                    <td
                      key={m.slug}
                      className={`py-3 pr-4 font-mono tabular-nums ${winClass(winners.context, idx)}`}
                    >
                      {formatTokens(m.contextTokens)}
                      {winBadge(winners.context, idx)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Max output
                    <TermHint termId="max-output-tokens" />
                  </td>
                  {selectedModels.map((m, idx) => (
                    <td
                      key={m.slug}
                      className={`py-3 pr-4 font-mono tabular-nums ${winClass(winners.maxOutput, idx)}`}
                    >
                      {formatTokens(m.maxOutputTokens)}
                      {winBadge(winners.maxOutput, idx)}
                    </td>
                  ))}
                </tr>
                {hasSpeed ? (
                  <tr>
                    <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                      Output speed
                      <TermHint termId="tokens-per-second" />
                    </td>
                    {selectedModels.map((m, idx) => (
                      <td
                        key={m.slug}
                        className={`py-3 pr-4 font-mono tabular-nums ${winClass(winners.speed, idx)}`}
                      >
                        {m.speedTokensPerSec !== null && m.speedTokensPerSec !== undefined
                          ? `${Math.round(m.speedTokensPerSec)} tok/s`
                          : "—"}
                        {winBadge(winners.speed, idx)}
                      </td>
                    ))}
                  </tr>
                ) : null}
                {hasTtft ? (
                  <tr>
                    <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                      First-token latency
                      <TermHint termId="ttft" />
                    </td>
                    {selectedModels.map((m, idx) => (
                      <td
                        key={m.slug}
                        className={`py-3 pr-4 font-mono tabular-nums ${winClass(winners.ttft, idx)}`}
                      >
                        {m.ttftSeconds !== null && m.ttftSeconds !== undefined
                          ? `${m.ttftSeconds.toFixed(2)}s`
                          : "—"}
                        {winBadge(winners.ttft, idx)}
                      </td>
                    ))}
                  </tr>
                ) : null}
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Access &amp; license
                    <TermHint termId="open-weights" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4">
                      {formatAccessLabel(m.openWeights, m.license, "Closed")}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">Parameters</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono tabular-nums">
                      {m.parameterCountB !== null ? `${m.parameterCountB}B` : "—"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">Release date</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono text-xs tabular-nums">
                      {m.releasedAt && m.releasedAt !== "—" ? m.releasedAt : "—"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">Modality</td>
                  {selectedModels.map((m) => {
                    const hasIn = m.modalitiesIn.length > 0;
                    const hasOut = m.modalitiesOut.length > 0;
                    return (
                      <td key={m.slug} className="py-3 pr-4 text-xs capitalize">
                        {hasIn || hasOut
                          ? `${hasIn ? m.modalitiesIn.join(", ") : "—"} → ${hasOut ? m.modalitiesOut.join(", ") : "—"}`
                          : "—"}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">Best for</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 text-xs text-[var(--ink)]/90">
                      {resolveBestFor(m)}
                    </td>
                  ))}
                </tr>
                <tr className="bg-[var(--paper)]/40">
                  <td
                    colSpan={selectedModels.length + 1}
                    className="py-2 pr-4 text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]"
                  >
                    Benchmarks
                    <TermHint termId="benchmark" />
                  </td>
                </tr>
                {showFallbackIntelligenceRow && (
                  <tr>
                    <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">
                      Intelligence Index
                      <TermHint termId="intelligence-index" />
                    </td>
                    {selectedModels.map((m, idx) => {
                      const hasVal =
                        m.intelligenceIndex !== null && m.intelligenceIndex !== undefined;
                      const unscored = !hasVerifiedBenchmarkScore(m);
                      return (
                        <td
                          key={m.slug}
                          className={`py-2.5 pr-4 font-mono text-xs tabular-nums ${winClass(winners.intelligence, idx)}`}
                        >
                          {hasVal ? (
                            <>
                              {m.intelligenceIndex}
                              {winBadge(winners.intelligence, idx)}
                            </>
                          ) : unscored ? (
                            <span className="font-sans text-[11px] text-[var(--mute)]">
                              No score yet
                            </span>
                          ) : (
                            <span className="text-[var(--mute)]">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                )}
                {displayedBenchmarks.length > 0 ? (
                  displayedBenchmarks.map((b) => (
                    <tr key={b.key}>
                      <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">
                        <span>{b.label}</span>
                      </td>
                      {b.values.map((val, idx) => {
                        const model = selectedModels[idx]!;
                        const unscored = !hasVerifiedBenchmarkScore(model);
                        return (
                          <td
                            key={model.slug}
                            className={`py-2.5 pr-4 font-mono text-xs tabular-nums ${winClass(b.winnerIndexes, idx)}`}
                          >
                            {val ? (
                              <>
                                {val.scoreLabel}
                                {winBadge(b.winnerIndexes, idx)}
                              </>
                            ) : unscored ? (
                              <span className="font-sans text-[11px] text-[var(--mute)]">
                                No score yet
                              </span>
                            ) : (
                              <span className="text-[var(--mute)]">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                ) : !showFallbackIntelligenceRow ? (
                  <tr>
                    <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Verified scores</td>
                    {selectedModels.map((m) => (
                      <td key={m.slug} className="py-2.5 pr-4 text-xs text-[var(--mute)]">
                        {hasVerifiedBenchmarkScore(m) ? "—" : "No score yet"}
                      </td>
                    ))}
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <section aria-labelledby="cost-calculator-heading">
            <WorkloadCostCalculator
              models={selectedModels}
              initialParams={workloadParams}
              onParamsChange={setWorkloadParams}
            />
          </section>
        </>
      )}
    </div>
  );
}
