"use client";

import { useMemo, useState } from "react";
import { CompanyLogo } from "@/components/CompanyLogo";
import { getCompanyPalette } from "@/lib/brand";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import type { CompanySlug } from "@/lib/data/types";
import { formatPrice } from "@/lib/pricing";

interface ExploreInsightsProps {
  points: ChartPoint[];
  pinnedSlugs: string[];
  selectedCompanies: CompanySlug[];
  onTogglePin: (slug: string) => void;
  onToggleCompany: (slug: CompanySlug) => void;
}

const TEN_K_CHAT_INPUT_TOKENS = 2_000_000;
const TEN_K_CHAT_OUTPUT_TOKENS = 1_000_000;

function estimateTenKChats(point: ChartPoint): number | null {
  if (point.inputPerMtok === null || point.outputPerMtok === null) return null;
  return (
    (point.inputPerMtok * TEN_K_CHAT_INPUT_TOKENS +
      point.outputPerMtok * TEN_K_CHAT_OUTPUT_TOKENS) /
    1_000_000
  );
}

export function ExploreInsights({
  points,
  pinnedSlugs,
  selectedCompanies,
  onTogglePin,
  onToggleCompany,
}: ExploreInsightsProps) {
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

  const labBreakdown = useMemo(() => {
    const map = new Map<
      CompanySlug,
      { slug: CompanySlug; name: string; total: number; open: number; prices: number[] }
    >();
    for (const p of points) {
      const existing = map.get(p.companySlug) ?? {
        slug: p.companySlug,
        name: p.companyName,
        total: 0,
        open: 0,
        prices: [],
      };
      existing.total += 1;
      if (p.openWeights) existing.open += 1;
      if (p.blendedPerMtok !== null && p.blendedPerMtok > 0) {
        existing.prices.push(p.blendedPerMtok);
      }
      map.set(p.companySlug, existing);
    }
    const rows = Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 10)
      .map((r) => {
        const sorted = [...r.prices].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median =
          sorted.length === 0
            ? null
            : sorted.length % 2 === 1
              ? sorted[mid]!
              : (sorted[mid - 1]! + sorted[mid]!) / 2;
        return { ...r, median };
      });
    const maxTotal = Math.max(...rows.map((r) => r.total), 1);
    return { rows, maxTotal };
  }, [points]);

  if (points.length === 0) return null;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Left: Cost, ranked */}
      <section
        aria-label="Cost ranked"
        className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-[var(--ink)]">Cost, ranked</h2>
            <p className="text-[11px] text-[var(--mute)]">
              Cheapest paid models{pinnedSlugs.length > 0 ? " + pinned" : ""} · click to pin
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
          <div className="space-y-2">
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
                        <span className="shrink-0 text-[10px] text-[var(--mute)]">Pinned</span>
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

      {/* Right: Lab coverage */}
      <section
        aria-label="Lab coverage"
        className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
      >
        <div className="mb-3">
          <h2 className="font-display text-sm font-semibold text-[var(--ink)]">Lab coverage</h2>
          <p className="text-[11px] text-[var(--mute)]">
            Top labs by model count · bright segment = open weights · click to filter
          </p>
        </div>

        <div className="space-y-2">
          {labBreakdown.rows.map((lab) => {
            const totalPct = Math.max(4, Math.round((lab.total / labBreakdown.maxTotal) * 100));
            const openPct = lab.total > 0 ? Math.round((lab.open / lab.total) * 100) : 0;
            const selected = selectedCompanies.includes(lab.slug);
            const color = getCompanyPalette(lab.slug).accent;
            return (
              <button
                key={lab.slug}
                type="button"
                onClick={() => onToggleCompany(lab.slug)}
                className={`block w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--paper)] ${
                  selected ? "bg-[var(--paper)] ring-1 ring-[var(--ink)]/50" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <CompanyLogo slug={lab.slug} size={14} />
                    <span className="truncate font-medium text-[var(--ink)]">{lab.name}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--mute)]">
                    <strong className="font-medium text-[var(--ink)]">{lab.total}</strong>
                    {lab.open > 0 ? ` (${lab.open} open)` : ""}
                    {lab.median !== null ? ` · ${formatPrice(lab.median)}` : ""}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--paper)]">
                  <div
                    className="flex h-full overflow-hidden rounded-full"
                    style={{ width: `${totalPct}%`, backgroundColor: color, opacity: 0.4 }}
                  >
                    {openPct > 0 && (
                      <div
                        className="h-full"
                        style={{ width: `${openPct}%`, backgroundColor: color, opacity: 1 }}
                      />
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
