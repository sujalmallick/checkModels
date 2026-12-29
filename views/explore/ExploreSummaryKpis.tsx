"use client";

import { useMemo } from "react";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import { formatPrice } from "@/lib/pricing";

interface ExploreSummaryKpisProps {
  points: ChartPoint[];
  totalCount?: number;
  onSelectModel?: (slug: string) => void;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function ExploreSummaryKpis({ points, onSelectModel }: ExploreSummaryKpisProps) {
  const stats = useMemo(() => {
    const paidPrices = points
      .map((p) => p.blendedPerMtok)
      .filter((v): v is number => v !== null && v > 0);
    const medianPrice = median(paidPrices);

    const cheapest1M = points
      .filter(
        (p) =>
          p.contextTokens !== null &&
          p.contextTokens >= 1_000_000 &&
          p.blendedPerMtok !== null &&
          p.blendedPerMtok > 0,
      )
      .sort((a, b) => (a.blendedPerMtok ?? Infinity) - (b.blendedPerMtok ?? Infinity))[0];

    return {
      pricedCount: paidPrices.length,
      medianPrice,
      cheapest1M: cheapest1M ?? null,
    };
  }, [points]);

  return (
    <div
      data-testid="explore-kpi-strip"
      className="grid grid-cols-2 gap-2.5 sm:gap-3"
    >
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-3">
        <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">Median blended</p>
        <p className="font-mono mt-1 text-xl font-semibold tabular-nums text-[var(--ink)]">
          {stats.medianPrice !== null ? formatPrice(stats.medianPrice) : "—"}
        </p>
        <p className="mt-0.5 text-[11px] text-[var(--mute)]">
          {stats.pricedCount} paid / 1M tokens
        </p>
      </div>

      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-3">
        <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">Lowest 1M+ ctx</p>
        {stats.cheapest1M ? (
          <>
            <button
              type="button"
              onClick={() => onSelectModel?.(stats.cheapest1M!.slug)}
              className="mt-1 block max-w-full truncate text-left font-mono text-xl font-semibold tabular-nums text-[var(--ink)] hover:underline"
              title={`Compare ${stats.cheapest1M.name}`}
            >
              {formatPrice(stats.cheapest1M.blendedPerMtok)}
            </button>
            <p className="mt-0.5 truncate text-[11px] text-[var(--mute)]">
              {stats.cheapest1M.name}
            </p>
          </>
        ) : (
          <>
            <p className="font-mono mt-1 text-xl font-semibold text-[var(--ink)]">—</p>
            <p className="mt-0.5 text-[11px] text-[var(--mute)]">No match in filter</p>
          </>
        )}
      </div>
    </div>
  );
}
