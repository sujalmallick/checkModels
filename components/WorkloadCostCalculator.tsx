"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import {
  MAX_REQUESTS_PER_DAY,
  MAX_TOKENS_PER_REQ,
  WORKLOAD_PRESETS,
  estimateWorkloadCost,
  findCheaperAlternatives,
  formatCompactTokens,
  formatSavingsPct,
  formatUsd,
  getModalityCategory,
  type WorkloadParams,
  type WorkloadPresetId,
} from "@/lib/calculator";
import { formatTokens } from "@/lib/pricing";
import { CompanyLogo } from "@/components/CompanyLogo";

interface WorkloadCostCalculatorProps {
  models: ModelItem[];
  allModels?: ModelItem[];
  headingId?: string;
  defaultExpanded?: boolean;
  initialParams?: WorkloadParams;
  onParamsChange?: (params: WorkloadParams) => void;
}

const PRESET_LIST = [WORKLOAD_PRESETS.chat, WORKLOAD_PRESETS.coding, WORKLOAD_PRESETS.bulk];

const REASONING_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: "None (0%)" },
  { value: 0.5, label: "+50% output" },
  { value: 1, label: "+100% (2×)" },
  { value: 2, label: "+200% (3×)" },
];

function parseCommittedInt(
  raw: string,
  max: number,
): { ok: true; value: number; capped: boolean } | { ok: false } {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned || !/^\d+$/.test(cleaned)) return { ok: false };
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return { ok: false };
  if (parsed > max) return { ok: true, value: max, capped: true };
  return { ok: true, value: parsed, capped: false };
}

function getLimitWarnings(models: readonly ModelItem[], params: WorkloadParams): string[] {
  const warnings: string[] = [];
  const totalReqTokens = params.inputTokensPerReq + params.outputTokensPerReq;

  for (const model of models) {
    const parts: string[] = [];
    if (model.contextTokens !== null && totalReqTokens > model.contextTokens) {
      parts.push(
        `total tokens (${formatTokens(totalReqTokens)}) exceed ${formatTokens(model.contextTokens)} context`,
      );
    }
    if (model.maxOutputTokens !== null && params.outputTokensPerReq > model.maxOutputTokens) {
      parts.push(
        `output (${formatTokens(params.outputTokensPerReq)}) exceeds ${formatTokens(model.maxOutputTokens)} max output`,
      );
    }
    if (parts.length > 0) {
      warnings.push(`${model.name}: ${parts.join("; ")}.`);
    }
  }
  return warnings;
}

function matchesPreset(params: WorkloadParams): WorkloadPresetId | null {
  for (const preset of PRESET_LIST) {
    if (
      params.inputTokensPerReq === preset.inputTokensPerReq &&
      params.outputTokensPerReq === preset.outputTokensPerReq &&
      params.requestsPerDay === preset.requestsPerDay &&
      Math.abs(params.cacheHitRatio - preset.cacheHitRatio) < 1e-6 &&
      (params.reasoningTokenMultiplier ?? 0) === 0 &&
      Math.abs((params.cacheWriteMultiplier ?? 1) - 1) < 1e-6 &&
      !params.batchDiscount
    ) {
      return preset.id;
    }
  }
  return null;
}

export function WorkloadCostCalculator({
  models,
  allModels,
  headingId = "cost-calculator-heading",
  defaultExpanded = false,
  initialParams,
  onParamsChange,
}: WorkloadCostCalculatorProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [params, setParams] = useState<WorkloadParams>(() => ({
    inputTokensPerReq: initialParams?.inputTokensPerReq ?? WORKLOAD_PRESETS.chat.inputTokensPerReq,
    outputTokensPerReq:
      initialParams?.outputTokensPerReq ?? WORKLOAD_PRESETS.chat.outputTokensPerReq,
    requestsPerDay: initialParams?.requestsPerDay ?? WORKLOAD_PRESETS.chat.requestsPerDay,
    cacheHitRatio: initialParams?.cacheHitRatio ?? WORKLOAD_PRESETS.chat.cacheHitRatio,
    reasoningTokenMultiplier: initialParams?.reasoningTokenMultiplier ?? 0,
    cacheWriteMultiplier: initialParams?.cacheWriteMultiplier ?? 1,
    batchDiscount: initialParams?.batchDiscount ?? false,
  }));
  const [draftRequests, setDraftRequests] = useState(() => String(params.requestsPerDay));
  const [draftInput, setDraftInput] = useState(() => String(params.inputTokensPerReq));
  const [draftOutput, setDraftOutput] = useState(() => String(params.outputTokensPerReq));
  const [activePreset, setActivePreset] = useState<WorkloadPresetId | null>(() =>
    matchesPreset(params),
  );
  const [inputNotice, setInputNotice] = useState<string | null>(null);

  const baseId = useId();
  const panelId = `${baseId}-panel`;
  const requestsId = `${baseId}-requests`;
  const inputTokensId = `${baseId}-input-tokens`;
  const outputTokensId = `${baseId}-output-tokens`;
  const cacheSliderId = `${baseId}-cache-pct`;
  const reasoningId = `${baseId}-reasoning`;

  const commitParams = (next: WorkloadParams, presetId: WorkloadPresetId | null) => {
    setActivePreset(presetId);
    setParams(next);
    onParamsChange?.(next);
  };

  const applyPreset = (presetId: WorkloadPresetId) => {
    const preset = WORKLOAD_PRESETS[presetId];
    const next: WorkloadParams = {
      inputTokensPerReq: preset.inputTokensPerReq,
      outputTokensPerReq: preset.outputTokensPerReq,
      requestsPerDay: preset.requestsPerDay,
      cacheHitRatio: preset.cacheHitRatio,
      reasoningTokenMultiplier: 0,
      cacheWriteMultiplier: 1,
      batchDiscount: false,
    };
    setDraftRequests(String(next.requestsPerDay));
    setDraftInput(String(next.inputTokensPerReq));
    setDraftOutput(String(next.outputTokensPerReq));
    commitParams(next, presetId);
  };

  const updateParam = <K extends keyof WorkloadParams>(key: K, value: WorkloadParams[K]) => {
    const next = { ...params, [key]: value };
    commitParams(next, null);
  };

  const singleModel = models.length === 1 ? models[0]! : null;

  const singleEstimate = useMemo(
    () => (singleModel ? estimateWorkloadCost(singleModel, params) : null),
    [singleModel, params],
  );

  const alternatives = useMemo(() => {
    if (!singleModel || !allModels || allModels.length === 0) return [];
    return findCheaperAlternatives(singleModel, allModels, params, 3);
  }, [singleModel, allModels, params]);

  const multiEstimates = useMemo(() => {
    if (models.length <= 1) return [];
    return models.map((m) => ({
      model: m,
      estimate: estimateWorkloadCost(m, params),
    }));
  }, [models, params]);

  const maxMonthlyUsd = useMemo(() => {
    let max = 0;
    for (const row of multiEstimates) {
      if (row.estimate.monthlyUsd !== null && row.estimate.monthlyUsd > max) {
        max = row.estimate.monthlyUsd;
      }
    }
    return max;
  }, [multiEstimates]);

  const lowestMonthlyUsd = useMemo(() => {
    const priced = multiEstimates
      .map((r) => r.estimate.monthlyUsd)
      .filter((v): v is number => v !== null);
    if (priced.length < 2) return null;
    const min = Math.min(...priced);
    const max = Math.max(...priced);
    return min < max ? min : null;
  }, [multiEstimates]);

  const limitWarnings = useMemo(() => getLimitWarnings(models, params), [models, params]);
  const modelsWithoutCachedRate = useMemo(
    () => (params.cacheHitRatio > 0 ? models.filter((m) => m.cachedInputPerMtok === null) : []),
    [models, params.cacheHitRatio],
  );

  if (models.length === 0) return null;

  const cachePct = Math.round(params.cacheHitRatio * 100);
  const monthlyRequests = params.requestsPerDay * 30;
  const monthlyInTokens = monthlyRequests * params.inputTokensPerReq;
  const monthlyOutTokens = monthlyRequests * params.outputTokensPerReq;
  const maxSavingsVsHighest =
    lowestMonthlyUsd !== null && maxMonthlyUsd > lowestMonthlyUsd
      ? maxMonthlyUsd - lowestMonthlyUsd
      : null;
  const collapsedPreview =
    singleModel && singleEstimate
      ? singleEstimate.hasPricing && singleEstimate.monthlyUsd !== null
        ? activePreset === "chat"
          ? `Chat preset: ${formatUsd(singleEstimate.monthlyUsd)}/mo`
          : activePreset
            ? `${WORKLOAD_PRESETS[activePreset].label}: ${formatUsd(singleEstimate.monthlyUsd)}/mo`
            : `Custom workload: ${formatUsd(singleEstimate.monthlyUsd)}/mo`
        : "Price not published"
      : `Compare monthly spend across ${models.length} models`;

  const alternativesCategory =
    alternatives[0]?.modalityCategory ?? (singleModel ? getModalityCategory(singleModel) : "text");

  const toggleButton = (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={expanded ? panelId : undefined}
      onClick={() => setExpanded((prev) => !prev)}
      className="min-h-[36px] touch-target-44 inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--paper)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
    >
      <span>{expanded ? "Hide" : "Calculate cost"}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
      >
        <path
          d="M4 6l4 4 4-4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );

  if (!expanded) {
    return (
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id={headingId} className="font-display text-lg font-semibold text-[var(--ink)]">
              Workload cost calculator
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--mute)]">{collapsedPreview}</p>
          </div>
          {toggleButton}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-xl font-semibold text-[var(--ink)]">
            Workload cost calculator
          </h2>
          <p className="mt-1 text-xs text-[var(--mute)]">
            Estimate per-request, daily, 30-day monthly, and annual API spend for your traffic.
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-[var(--mute)]">
              {monthlyRequests.toLocaleString("en-US")} req / 30d
            </span>
            {toggleButton}
          </div>
          <span className="font-mono text-[11px] text-[var(--mute)]">
            {formatCompactTokens(monthlyInTokens)} in · {formatCompactTokens(monthlyOutTokens)} out
            / 30d
          </span>
        </div>
      </div>

      <div id={panelId}>
        {/* Preset buttons */}
        <div role="group" aria-label="Workload presets" className="mt-4 flex flex-wrap gap-2">
          {PRESET_LIST.map((preset) => {
            const isSelected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => applyPreset(preset.id)}
                className={`min-h-[44px] rounded-full border px-4 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                  isSelected
                    ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink)]"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Numeric & slider controls */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label htmlFor={requestsId} className="block text-xs font-medium text-[var(--mute)]">
              Requests / day
            </label>
            <input
              id={requestsId}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_REQUESTS_PER_DAY}
              step={50}
              value={draftRequests}
              onChange={(e) => {
                setDraftRequests(e.target.value);
                setInputNotice(null);
              }}
              onBlur={() => {
                const parsed = parseCommittedInt(draftRequests, MAX_REQUESTS_PER_DAY);
                if (!parsed.ok) {
                  setDraftRequests(String(params.requestsPerDay));
                  setInputNotice("Enter a whole number of requests per day.");
                  return;
                }
                setDraftRequests(String(parsed.value));
                updateParam("requestsPerDay", parsed.value);
                setInputNotice(
                  parsed.capped
                    ? `Requests / day capped at ${MAX_REQUESTS_PER_DAY.toLocaleString("en-US")}.`
                    : null,
                );
              }}
              className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 font-mono text-sm text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={inputTokensId} className="block text-xs font-medium text-[var(--mute)]">
              Avg input tokens / req
            </label>
            <input
              id={inputTokensId}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_TOKENS_PER_REQ}
              step={100}
              value={draftInput}
              onChange={(e) => {
                setDraftInput(e.target.value);
                setInputNotice(null);
              }}
              onBlur={() => {
                const parsed = parseCommittedInt(draftInput, MAX_TOKENS_PER_REQ);
                if (!parsed.ok) {
                  setDraftInput(String(params.inputTokensPerReq));
                  setInputNotice("Enter a whole number of input tokens.");
                  return;
                }
                setDraftInput(String(parsed.value));
                updateParam("inputTokensPerReq", parsed.value);
                setInputNotice(
                  parsed.capped
                    ? `Input tokens capped at ${MAX_TOKENS_PER_REQ.toLocaleString("en-US")}.`
                    : null,
                );
              }}
              className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 font-mono text-sm text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={outputTokensId}
              className="block text-xs font-medium text-[var(--mute)]"
            >
              Avg output tokens / req
            </label>
            <input
              id={outputTokensId}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_TOKENS_PER_REQ}
              step={50}
              value={draftOutput}
              onChange={(e) => {
                setDraftOutput(e.target.value);
                setInputNotice(null);
              }}
              onBlur={() => {
                const parsed = parseCommittedInt(draftOutput, MAX_TOKENS_PER_REQ);
                if (!parsed.ok) {
                  setDraftOutput(String(params.outputTokensPerReq));
                  setInputNotice("Enter a whole number of output tokens.");
                  return;
                }
                setDraftOutput(String(parsed.value));
                updateParam("outputTokensPerReq", parsed.value);
                setInputNotice(
                  parsed.capped
                    ? `Output tokens capped at ${MAX_TOKENS_PER_REQ.toLocaleString("en-US")}.`
                    : null,
                );
              }}
              className="min-h-[44px] w-full rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 font-mono text-sm text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label htmlFor={cacheSliderId} className="font-medium text-[var(--mute)]">
                Cached input %
              </label>
              <span className="font-mono font-medium tabular-nums text-[var(--ink)]">
                {cachePct}%
              </span>
            </div>
            <div className="flex min-h-[44px] items-center rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3">
              <input
                id={cacheSliderId}
                type="range"
                min={0}
                max={100}
                step={5}
                value={cachePct}
                onChange={(e) =>
                  updateParam(
                    "cacheHitRatio",
                    Math.min(100, Math.max(0, Number(e.target.value))) / 100,
                  )
                }
                className="h-6 w-full cursor-pointer accent-[var(--ink)]"
              />
            </div>
          </div>
        </div>

        {/* Advanced modifiers: reasoning tokens, cache write surcharge, batch 50% discount */}
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--paper)]/60 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor={reasoningId} className="font-medium text-[var(--mute)]">
              Reasoning tokens
            </label>
            <select
              id={reasoningId}
              value={params.reasoningTokenMultiplier ?? 0}
              onChange={(e) => updateParam("reasoningTokenMultiplier", Number(e.target.value))}
              className="min-h-[34px] rounded-lg border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1 font-mono text-xs text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none"
            >
              {REASONING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <label
            title={
              cachePct === 0
                ? "Applies when Cached input % is greater than 0"
                : "Multiplies uncached input tokens by 1.25× (e.g. Anthropic prompt cache writes)"
            }
            className={`inline-flex min-h-[34px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 transition-colors ${
              (params.cacheWriteMultiplier ?? 1) > 1
                ? "border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)]"
                : "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)]"
            } ${cachePct === 0 ? "opacity-60" : ""}`}
          >
            <input
              type="checkbox"
              checked={(params.cacheWriteMultiplier ?? 1) > 1}
              onChange={(e) => updateParam("cacheWriteMultiplier", e.target.checked ? 1.25 : 1)}
              className="h-3.5 w-3.5 accent-[var(--ink)]"
            />
            <span>Cache write 1.25×</span>
          </label>

          <label
            className={`inline-flex min-h-[34px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 transition-colors ${
              params.batchDiscount
                ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                : "border-[var(--line)] bg-[var(--paper)] text-[var(--mute)]"
            }`}
          >
            <input
              type="checkbox"
              checked={Boolean(params.batchDiscount)}
              onChange={(e) => updateParam("batchDiscount", e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--ink)]"
            />
            <span>Batch API (−50%)</span>
          </label>
        </div>

        {inputNotice && (
          <p role="status" className="mt-3 text-xs text-amber-200">
            {inputNotice}
          </p>
        )}

        {limitWarnings.length > 0 && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
          >
            <p className="font-medium">Workload exceeds published model limit</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-100/90">
              {limitWarnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Single-model output */}
        {singleModel && singleEstimate && (
          <div className="mt-5 space-y-5">
            {!singleEstimate.hasPricing ? (
              <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-4 py-4 text-sm">
                <p className="font-medium text-[var(--ink)]">Pricing unavailable or incomplete</p>
                <p className="mt-1 text-xs text-[var(--mute)]">
                  Both input and output token prices are required to estimate workload cost for{" "}
                  {singleModel.name}.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3.5">
                    <p className="text-xs text-[var(--mute)]">Per request</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
                      {formatUsd(singleEstimate.perRequestUsd)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3.5">
                    <p className="text-xs text-[var(--mute)]">Daily</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
                      {formatUsd(singleEstimate.dailyUsd)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3.5">
                    <p className="text-xs text-[var(--mute)]">Monthly (30d)</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
                      {formatUsd(singleEstimate.monthlyUsd)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3.5">
                    <p className="text-xs text-[var(--mute)]">Annual</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
                      {formatUsd(singleEstimate.annualUsd)}
                    </p>
                  </div>
                </div>

                {params.cacheHitRatio > 0 && singleModel.cachedInputPerMtok === null && (
                  <p className="text-xs text-[var(--mute)]">
                    Cached input rate is not published for this model; cached tokens are calculated
                    at the standard input rate.
                  </p>
                )}
              </>
            )}

            {alternatives.length > 0 && (
              <div className="border-t border-[var(--line)] pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                    Cheaper alternatives for this workload
                  </h3>
                  <span className="text-[11px] text-[var(--mute)]">
                    Active {alternativesCategory} alternatives · verified pricing
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {alternatives.map((alt) => (
                    <Link
                      key={alt.model.slug}
                      href={`/m/${alt.model.slug}`}
                      className="flex min-h-[44px] flex-col justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-2.5 transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <CompanyLogo slug={alt.model.companySlug} size={14} />
                            <span className="truncate text-xs font-medium text-[var(--ink)]">
                              {alt.model.name}
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono text-xs tabular-nums text-[var(--mute)]">
                            {formatUsd(alt.monthlyUsd)} / mo
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-emerald-300">
                          {formatSavingsPct(alt.savingsPct)}
                        </span>
                      </div>
                      {(alt.contextTokens !== null ||
                        alt.intelligenceIndex !== null ||
                        alt.priceCheckedAt !== null) && (
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[var(--mute)]">
                          {alt.contextTokens !== null && (
                            <span className="rounded border border-[var(--line)] px-1.5 py-0.5">
                              {formatTokens(alt.contextTokens)} ctx
                            </span>
                          )}
                          {alt.intelligenceIndex !== null && (
                            <span className="rounded border border-[var(--line)] px-1.5 py-0.5">
                              II {alt.intelligenceIndex}
                            </span>
                          )}
                          {alt.priceCheckedAt !== null && (
                            <span className="rounded border border-[var(--line)] px-1.5 py-0.5">
                              {alt.priceCheckedAt}
                            </span>
                          )}
                        </div>
                      )}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Multi-model comparison mode */}
        {models.length > 1 && (
          <div className="mt-5 space-y-4">
            <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                  Monthly (30d) cost comparison
                </p>
                {maxSavingsVsHighest !== null && (
                  <p className="font-mono text-xs text-emerald-300">
                    Save up to {formatUsd(maxSavingsVsHighest)}/mo
                  </p>
                )}
              </div>
              {multiEstimates.map(({ model, estimate }) => {
                const barPct =
                  estimate.hasPricing && estimate.monthlyUsd !== null && maxMonthlyUsd > 0
                    ? Math.max(2, (estimate.monthlyUsd / maxMonthlyUsd) * 100)
                    : 0;
                const isLowest =
                  lowestMonthlyUsd !== null &&
                  estimate.monthlyUsd !== null &&
                  estimate.monthlyUsd === lowestMonthlyUsd;

                return (
                  <div key={model.slug} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <CompanyLogo slug={model.companySlug} size={14} />
                        <Link
                          href={`/m/${model.slug}`}
                          className="font-medium text-[var(--ink)] hover:underline"
                        >
                          {model.name}
                        </Link>
                        {isLowest && (
                          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            Lowest
                          </span>
                        )}
                      </div>
                      <span className="font-mono font-medium tabular-nums text-[var(--ink)]">
                        {estimate.hasPricing
                          ? `${formatUsd(estimate.monthlyUsd)} / mo`
                          : "Price not published"}
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface)]"
                    >
                      {estimate.hasPricing && (
                        <div
                          className="h-full rounded-full bg-[var(--ink)]/85 transition-all"
                          style={{
                            width: `${estimate.monthlyUsd === 0 ? 0 : barPct}%`,
                          }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--paper)]">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--mute)]">
                    <th scope="col" className="px-3.5 py-2.5">
                      Model
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 text-right">
                      Per request
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 text-right">
                      Daily
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 text-right">
                      Monthly (30d)
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 text-right">
                      Annual
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {multiEstimates.map(({ model, estimate }) => (
                    <tr key={model.slug}>
                      <td className="px-3.5 py-2.5 font-medium text-[var(--ink)]">{model.name}</td>
                      {estimate.hasPricing ? (
                        <>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--ink)]">
                            {formatUsd(estimate.perRequestUsd)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--ink)]">
                            {formatUsd(estimate.dailyUsd)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[var(--ink)]">
                            {formatUsd(estimate.monthlyUsd)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--ink)]">
                            {formatUsd(estimate.annualUsd)}
                          </td>
                        </>
                      ) : (
                        <td colSpan={4} className="px-3.5 py-2.5 text-right text-[var(--mute)]">
                          Pricing unavailable
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {modelsWithoutCachedRate.length > 0 && (
              <p className="text-xs text-[var(--mute)]">
                Cached input rate not published for{" "}
                {modelsWithoutCachedRate.map((m) => m.name).join(", ")}; cached tokens use the
                standard input rate.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
