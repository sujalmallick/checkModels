"use client";

import Link from "next/link";
import { CompanyLogo } from "@/components/CompanyLogo";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import { formatPrice, formatTokens } from "@/lib/pricing";

interface ExploreShelfProps {
  pinned: ChartPoint[];
  onUnpin: (slug: string) => void;
  onClearAll: () => void;
}

export function ExploreShelf({ pinned, onUnpin, onClearAll }: ExploreShelfProps) {
  if (pinned.length === 0) return null;

  const compareHref = `/compare?models=${pinned.map((p) => encodeURIComponent(p.slug)).join(",")}`;

  return (
    <section
      aria-label="Pinned models shelf"
      data-testid="explore-shelf"
      className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h3 className="font-display text-sm font-semibold text-[var(--ink)]">
            Pinned Shelf ({pinned.length}/3)
          </h3>
          <span className="text-xs text-[var(--mute)]">Press Esc or click × to unpin</span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <Link
            href={compareHref}
            className="rounded-full bg-[var(--ink)] px-3.5 py-1.5 font-medium text-[var(--paper)] transition-opacity hover:opacity-90"
          >
            Open full compare &rarr;
          </Link>
          <button
            type="button"
            onClick={onClearAll}
            className="text-[var(--mute)] underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
          >
            Unpin all
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--mute)]">
              <th className="py-2 pr-4 font-medium">Model</th>
              <th className="px-3 py-2 font-medium">In / Out ($/1M)</th>
              <th className="px-3 py-2 font-medium">Blended</th>
              <th className="px-3 py-2 font-medium">Intelligence</th>
              <th className="px-3 py-2 font-medium">Speed (v3)</th>
              <th className="px-3 py-2 font-medium">Context</th>
              <th className="px-3 py-2 font-medium">Weights</th>
              <th className="py-2 pl-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {pinned.map((p) => (
              <tr key={p.slug} data-testid={`shelf-row-${p.slug}`}>
                <td className="py-2.5 pr-4">
                  <div className="flex items-center gap-2">
                    <CompanyLogo slug={p.companySlug} className="h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-display font-medium text-[var(--ink)]">{p.name}</div>
                      <div className="text-[11px] text-[var(--mute)]">{p.companyName}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2.5 font-mono text-[var(--ink)]">
                  {formatPrice(p.inputPerMtok)} / {formatPrice(p.outputPerMtok)}
                </td>
                <td className="px-3 py-2.5 font-mono font-semibold text-[var(--ink)]">
                  {formatPrice(p.blendedPerMtok)}
                </td>
                <td className="px-3 py-2.5 font-mono text-[var(--ink)]">
                  {p.intelligenceIndex !== null
                    ? `${p.intelligenceIndex} (${p.intelligenceIndexVersion})`
                    : "—"}
                </td>
                <td className="px-3 py-2.5 font-mono text-[var(--ink)]">
                  {p.speedTokensPerSec !== null ? `${p.speedTokensPerSec} t/s` : "—"}
                </td>
                <td className="px-3 py-2.5 font-mono text-[var(--ink)]">
                  {formatTokens(p.contextTokens)}
                </td>
                <td className="px-3 py-2.5 text-[var(--mute)]">
                  {p.openWeights ? "Open weights" : "Closed weights"}
                </td>
                <td className="py-2.5 pl-3 text-right">
                  <div className="inline-flex items-center gap-2">
                    <Link
                      href={`/m/${p.slug}`}
                      className="rounded-md border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--ink)]"
                    >
                      Open full details
                    </Link>
                    <button
                      type="button"
                      aria-label={`Unpin ${p.name}`}
                      onClick={() => onUnpin(p.slug)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--line)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
                    >
                      &times;
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
