"use client";

import Link from "next/link";
import { CompanyLogo } from "@/components/CompanyLogo";
import { TermHint } from "@/components/TermHint";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import { formatPrice, formatTokens } from "@/lib/pricing";

interface ExploreTableProps {
  points: ChartPoint[];
  pinnedSlugs: string[];
  onTogglePin: (slug: string) => void;
}

export function ExploreTable({ points, pinnedSlugs, onTogglePin }: ExploreTableProps) {
  return (
    <div
      data-testid="explore-table-view"
      className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]"
    >
      <table className="w-full min-w-[740px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--mute)]">
            <th className="px-4 py-3 font-medium">Model</th>
            <th className="px-3 py-3 font-medium">
              Blended ($ / 1M tokens)
              <TermHint termId="blended-price" />
            </th>
            <th className="px-3 py-3 font-medium">
              Input / Output ($ / 1M tokens)
              <TermHint termId="input-vs-output-price" />
            </th>
            <th className="px-3 py-3 font-medium">
              Intelligence Index
              <TermHint termId="intelligence-index" />
            </th>
            <th className="px-3 py-3 font-medium">Speed (tokens/sec)</th>
            <th className="px-3 py-3 font-medium">
              Context window
              <TermHint termId="context-window" />
            </th>
            <th className="px-3 py-3 font-medium">
              Weights
              <TermHint termId="open-weights" />
            </th>
            <th className="px-3 py-3 font-medium">Released</th>
            <th className="px-4 py-3 text-right font-medium">Pin / Details</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--line)]">
          {points.map((p) => {
            const isPinned = pinnedSlugs.includes(p.slug);
            return (
              <tr key={p.slug} className="hover:bg-[var(--paper)]/60">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <CompanyLogo slug={p.companySlug} className="h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-display font-medium text-[var(--ink)]">{p.name}</div>
                      <div className="text-[11px] text-[var(--mute)]">{p.companyName}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3 font-mono font-semibold text-[var(--ink)]">
                  {formatPrice(p.blendedPerMtok)}
                </td>
                <td className="px-3 py-3 font-mono text-[var(--mute)]">
                  {formatPrice(p.inputPerMtok)} / {formatPrice(p.outputPerMtok)}
                </td>
                <td className="px-3 py-3 font-mono text-[var(--ink)]">
                  {p.intelligenceIndex !== null
                    ? `${p.intelligenceIndex} (${p.intelligenceIndexVersion})`
                    : "No score"}
                </td>
                <td className="px-3 py-3 font-mono text-[var(--ink)]">
                  {p.speedTokensPerSec !== null ? `${p.speedTokensPerSec} tokens/sec` : "No score"}
                </td>
                <td className="px-3 py-3 font-mono text-[var(--ink)]">
                  {formatTokens(p.contextTokens)}
                </td>
                <td className="px-3 py-3 text-[var(--mute)]">
                  {p.openWeights ? "Open weights" : "Closed weights"}
                </td>
                <td className="px-3 py-3 font-mono text-[var(--mute)]">{p.releasedAt}</td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onTogglePin(p.slug)}
                      disabled={!isPinned && pinnedSlugs.length >= 3}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        isPinned
                          ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                          : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-40"
                      }`}
                    >
                      {isPinned ? "Pinned" : "Pin"}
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
  );
}
