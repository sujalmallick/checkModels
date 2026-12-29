"use client";

import { useMemo, useState } from "react";
import { CompanyLogo } from "@/components/CompanyLogo";
import { getCompanyPalette } from "@/lib/brand";
import { estimateWorkloadCost, WORKLOAD_PRESETS } from "@/lib/calculator";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import type { CompanySlug } from "@/lib/data/types";
import { formatPrice } from "@/lib/pricing";

interface ExploreInsightsProps {
  points: ChartPoint[];
  pinnedSlugs: string[];
  selectedCompanies?: CompanySlug[];
  onTogglePin: (slug: string) => void;
  onToggleCompany?: (slug: CompanySlug) => void;
}

const TEN_K_CHAT_COUNT = 10_000;

export function estimateTenKChats(
  point: Pick<ChartPoint, "inputPerMtok" | "outputPerMtok">,
): number | null {
  const estimate = estimateWorkloadCost(
    {
      inputPerMtok: point.inputPerMtok,
      outputPerMtok: point.outputPerMtok,
      cachedInputPerMtok: null,
    },
    {
      ...WORKLOAD_PRESETS.chat,
      requestsPerDay: TEN_K_CHAT_COUNT,
    },
  );
  return estimate.dailyUsd;
}

export function ExploreInsights({ points, pinnedSlugs, onTogglePin }: ExploreInsightsProps) {
  const [priceUnit, setPriceUnit] = useState<"mtok" | "chats">("mtok");

  const costRanked = useMemo(() => {
    const paid = points
      .filter((p) => p.blendedPerMtok !== null && p.blendedPerMtok > 0)
      .sort((a, b) => (a.blendedPerMtok ?? Infinity) - (b.blendedPerMtok ?? Infinity));

    const pinned = paid.filter((p) => pinnedSlugs.includes(p.slug));
    const rest = paid.filter((p) => !pinnedSlugs.includes(p.slug));
    const rows = [...pinned, ...rest.slice(0, Math.max(0, 8 - pinned.length))].sort(
      (a, b) => (a.blendedPerMtok ?? Infinity) - (b.blendedPerMtok ?? Infinity),
    );
    const maxVal = Math.max(
      ...rows.map((p) =>
        priceUnit === "chats" ? (estimateTenKChats(p) ?? 0) : (p.blendedPerMtok ?? 0),
      ),
      0.01,
    );
    return { rows, maxVal };
  }, [points, pinnedSlugs, priceUnit]);

  if (points.length === 0) return null;

  const chatPresetInK = (WORKLOAD_PRESETS.chat.inputTokensPerReq / 1_000)
    .toFixed(1)
    .replace(/\.0$/, "");
  const chatPresetOut = WORKLOAD_PRESETS.chat.outputTokensPerReq;

  return (
    <section
      aria-label="Cost ranked"
      className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-semibold text-[var(--ink)]">Cost, ranked</h2>
          <p className="text-[11px] text-[var(--mute)]">
            {priceUnit === "chats"
              ? `10K chats (chat preset: ${chatPresetInK}K in / ${chatPresetOut} out per req)`
              : `Cheapest paid models${pinnedSlugs.length > 0 ? " + selected" : ""}`}{" "}
            · click to compare
          </p>
        </div>
        <div
          role="group"
          aria-label="Price display unit"
          className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--paper)] p-0.5 text-[11px]"
        >
          <button
            type="button"
            aria-pressed={priceUnit === "mtok"}
            onClick={() => setPriceUnit("mtok")}
            className={`rounded-md px-2 py-1 transition-colors ${
              priceUnit === "mtok"
                ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                : "text-[var(--mute)] hover:text-[var(--ink)]"
            }`}
          >
            $/1M
          </button>
          <button
            type="button"
            aria-pressed={priceUnit === "chats"}
            onClick={() => setPriceUnit("chats")}
            className={`rounded-md px-2 py-1 transition-colors ${
              priceUnit === "chats"
                ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                : "text-[var(--mute)] hover:text-[var(--ink)]"
            }`}
          >
            10K chats
          </button>
        </div>
      </div>

      {costRanked.rows.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--mute)]">
          No paid models in current filter.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {costRanked.rows.map((p) => {
            const val =
              priceUnit === "chats" ? (estimateTenKChats(p) ?? 0) : (p.blendedPerMtok ?? 0);
            const pct = Math.max(3, Math.round((val / costRanked.maxVal) * 100));
            const isPinned = pinnedSlugs.includes(p.slug);
            const color = getCompanyPalette(p.companySlug).accent;
            return (
              <button
                key={p.slug}
                type="button"
                onClick={() => onTogglePin(p.slug)}
                className={`group block w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--paper)] ${
                  isPinned ? "bg-[var(--paper)] ring-1 ring-[var(--ink)]/40" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <CompanyLogo slug={p.companySlug} size={14} />
                    <span className="truncate font-medium text-[var(--ink)]">{p.name}</span>
                    {isPinned && (
                      <span className="shrink-0 text-[10px] text-[var(--mute)]">In compare</span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ink)]">
                    {formatPrice(val)}
                    {priceUnit === "chats" ? "/10K" : ""}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--paper)]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: color }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
