"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CompanyLogo } from "@/components/CompanyLogo";
import { TermHint } from "@/components/TermHint";
import { MAX_COMPARE_MODELS } from "@/lib/compare-matrix";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import { formatPrice, formatTokens } from "@/lib/pricing";

interface ExploreTableProps {
  points: ChartPoint[];
  pinnedSlugs: string[];
  onTogglePin: (slug: string) => void;
  onHoverSlug?: (slug: string | null) => void;
}

type TableSortKey = "name" | "blended" | "context" | "score" | "speed" | "released";

export function ExploreTable({ points, pinnedSlugs, onTogglePin, onHoverSlug }: ExploreTableProps) {
  const [sortKey, setSortKey] = useState<TableSortKey>("blended");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [limit, setLimit] = useState(40);
  const [hasOpened, setHasOpened] = useState(false);

  const hasAnyScore = useMemo(() => points.some((p) => p.intelligenceIndex !== null), [points]);
  const hasAnySpeed = useMemo(() => points.some((p) => p.speedTokensPerSec !== null), [points]);

  const sortedPoints = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...points].sort((a, b) => {
      if (sortKey === "name") return a.name.localeCompare(b.name) * dir;
      if (sortKey === "released") return a.releasedAt.localeCompare(b.releasedAt) * dir;

      const getVal = (p: ChartPoint): number | null => {
        if (sortKey === "blended") return p.blendedPerMtok;
        if (sortKey === "context") return p.contextTokens;
        if (sortKey === "score") return p.intelligenceIndex;
        if (sortKey === "speed") return p.speedTokensPerSec;
        return null;
      };
      const va = getVal(a);
      const vb = getVal(b);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return (va - vb) * dir;
    });
  }, [points, sortKey, sortDir]);

  const visiblePoints = sortedPoints.slice(0, limit);

  const handleSort = (key: TableSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "blended" || key === "name" ? "asc" : "desc");
    }
  };

  const renderSortBtn = (key: TableSortKey, label: string, hintId?: string) => {
    const active = sortKey === key;
    return (
      <span className="inline-flex items-center">
        <button
          type="button"
          onClick={() => handleSort(key)}
          className={`inline-flex items-center gap-1 uppercase tracking-wider transition-colors hover:text-[var(--ink)] ${
            active ? "font-semibold text-[var(--ink)]" : "font-medium text-[var(--mute)]"
          }`}
        >
          <span>{label}</span>
          <span aria-hidden="true" className="text-[9px]">
            {active ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
          </span>
        </button>
        {hintId && <TermHint termId={hintId} />}
      </span>
    );
  };

  return (
    <section
      id="explore-table-section"
      data-testid="explore-table-view"
      className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]"
    >
      <details
        className="group"
        onToggle={(e) => {
          if (e.currentTarget.open && !hasOpened) {
            setHasOpened(true);
          }
        }}
      >
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <div>
            <h2 className="font-display inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
              <span>All matching models ({points.length})</span>
              <span
                aria-hidden="true"
                className="text-[11px] font-normal text-[var(--mute)] transition-transform group-open:rotate-180"
              >
                ▾
              </span>
            </h2>
            <p className="text-[11px] text-[var(--mute)]">
              Click to expand table · hover a row to highlight on the chart
            </p>
          </div>
          <Link
            href="/?view=list&company=all"
            onClick={(e) => e.stopPropagation()}
            className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--paper)] px-3 py-1 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            Open in Model list →
          </Link>
        </summary>

        <div className="overflow-x-auto border-t border-[var(--line)]">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line)] text-[11px] whitespace-nowrap">
                <th className="px-4 py-3">{renderSortBtn("name", "Model")}</th>
                <th className="px-3 py-3">
                  {renderSortBtn("blended", "Blended", "blended-price")}
                </th>
                <th className="px-3 py-3 font-medium uppercase tracking-wider text-[var(--mute)]">
                  <span className="inline-flex items-center whitespace-nowrap">
                    In / Out ($/1M)
                    <TermHint termId="input-vs-output-price" />
                  </span>
                </th>
                {hasAnyScore && (
                  <th className="px-3 py-3">
                    {renderSortBtn("score", "Score", "intelligence-index")}
                  </th>
                )}
                {hasAnySpeed && (
                  <th className="px-3 py-3">{renderSortBtn("speed", "Speed (t/s)")}</th>
                )}
                <th className="px-3 py-3">
                  {renderSortBtn("context", "Context", "context-window")}
                </th>
                <th className="px-3 py-3 font-medium uppercase tracking-wider text-[var(--mute)]">
                  <span className="inline-flex items-center whitespace-nowrap">
                    Weights
                    <TermHint termId="open-weights" />
                  </span>
                </th>
                <th className="px-3 py-3">{renderSortBtn("released", "Released")}</th>
                <th className="px-4 py-3 text-right font-medium uppercase tracking-wider text-[var(--mute)]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {hasOpened &&
                visiblePoints.map((p) => {
                  const isPinned = pinnedSlugs.includes(p.slug);
                  return (
                    <tr
                      key={p.slug}
                      onMouseEnter={() => onHoverSlug?.(p.slug)}
                      onMouseLeave={() => onHoverSlug?.(null)}
                      className={`transition-colors hover:bg-[var(--paper)]/70 ${
                        isPinned ? "bg-[var(--paper)]/50" : ""
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <CompanyLogo slug={p.companySlug} size={15} />
                          <div className="min-w-0">
                            <div className="font-display truncate font-medium text-[var(--ink)]">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-[var(--mute)]">{p.companyName}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-[var(--ink)]">
                        {formatPrice(p.blendedPerMtok)}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-[var(--mute)]">
                        {formatPrice(p.inputPerMtok)} / {formatPrice(p.outputPerMtok)}
                      </td>
                      {hasAnyScore && (
                        <td className="px-3 py-2.5 font-mono tabular-nums text-[var(--ink)]">
                          {p.intelligenceIndex !== null ? p.intelligenceIndex : "—"}
                        </td>
                      )}
                      {hasAnySpeed && (
                        <td className="px-3 py-2.5 font-mono tabular-nums text-[var(--ink)]">
                          {p.speedTokensPerSec !== null ? `${p.speedTokensPerSec}` : "—"}
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-mono tabular-nums text-[var(--ink)]">
                        {formatTokens(p.contextTokens)}
                      </td>
                      <td className="px-3 py-2.5 text-[var(--mute)]">
                        {p.openWeights ? "Open" : "Closed"}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-[var(--mute)]">
                        {p.releasedAt}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onTogglePin(p.slug)}
                            disabled={!isPinned && pinnedSlugs.length >= MAX_COMPARE_MODELS}
                            className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              isPinned
                                ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                                : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-40"
                            }`}
                          >
                            {isPinned ? "Added" : "Compare"}
                          </button>
                          <Link
                            href={`/m/${p.slug}`}
                            className="rounded-md border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1 text-[11px] text-[var(--ink)] hover:border-[var(--ink)]"
                          >
                            Details
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        {sortedPoints.length > limit && (
          <div className="border-t border-[var(--line)] px-4 py-3 text-center">
            <button
              type="button"
              onClick={() => setLimit((prev) => prev + 60)}
              className="rounded-full border border-[var(--line)] bg-[var(--paper)] px-4 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
            >
              Show more ({sortedPoints.length - limit} remaining)
            </button>
          </div>
        )}
      </details>
    </section>
  );
}
