"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CompanyLogo } from "@/components/CompanyLogo";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import { formatPrice, formatTokens } from "@/lib/pricing";

interface ExploreShelfProps {
  pinned: ChartPoint[];
  onUnpin: (slug: string) => void;
  onClearAll: () => void;
}

export function ExploreShelf({ pinned, onUnpin, onClearAll }: ExploreShelfProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (pinned.length === 0) return null;

  const hasAnyScore = pinned.some((p) => p.intelligenceIndex !== null);
  const hasAnySpeed = pinned.some((p) => p.speedTokensPerSec !== null);
  const compareHref = `/compare?models=${pinned.map((p) => encodeURIComponent(p.slug)).join(",")}`;

  const handleCopyLink = async () => {
    try {
      const fullUrl =
        typeof window !== "undefined" ? `${window.location.origin}${compareHref}` : compareHref;
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      aria-label="Compare selected models"
      data-testid="explore-shelf"
      className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="font-display text-sm font-semibold text-[var(--ink)]">
            Compare ({pinned.length}/3)
          </h3>
          <span className="hidden text-xs text-[var(--mute)] sm:inline">Esc or × to remove</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {pinned.length >= 2 ? (
            <>
              <button
                type="button"
                onClick={handleCopyLink}
                className="rounded-full border border-[var(--line)] bg-[var(--paper)] px-3 py-1.5 font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
              >
                {copied ? "Copied link ✓" : "Copy link"}
              </button>
              <Link
                href={compareHref}
                className="rounded-full bg-[var(--ink)] px-3.5 py-1.5 font-medium text-[var(--paper)] transition-opacity hover:opacity-90"
              >
                Compare {pinned.length} models →
              </Link>
            </>
          ) : (
            <span className="rounded-full border border-dashed border-[var(--line)] px-3 py-1.5 text-[11px] text-[var(--mute)]">
              Select 1 more to compare
            </span>
          )}
          <button
            type="button"
            onClick={onClearAll}
            className="px-1 text-[var(--mute)] underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
          >
            Clear all
          </button>
        </div>
      </div>

      {/* Mobile: stacked compact cards (zero horizontal clipping on 390px) */}
      <div className="space-y-2 sm:hidden">
        {pinned.map((p) => (
          <div
            key={p.slug}
            data-testid={`shelf-card-${p.slug}`}
            className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <CompanyLogo slug={p.companySlug} size={16} />
                <div className="min-w-0">
                  <div className="font-display truncate font-medium text-[var(--ink)]">
                    {p.name}
                  </div>
                  <div className="text-[11px] text-[var(--mute)]">{p.companyName}</div>
                </div>
              </div>
              <button
                type="button"
                aria-label={`Remove ${p.name} from compare`}
                onClick={() => onUnpin(p.slug)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--line)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
              >
                ×
              </button>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-[var(--line)] pt-2 font-mono text-[11px]">
              <div>
                <span className="block font-sans text-[10px] text-[var(--mute)]">Blended</span>
                <span className="font-semibold text-[var(--ink)]">
                  {formatPrice(p.blendedPerMtok)}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-[var(--mute)]">Context</span>
                <span className="text-[var(--ink)]">{formatTokens(p.contextTokens)}</span>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-[var(--mute)]">In / Out</span>
                <span className="text-[var(--ink)]">
                  {formatPrice(p.inputPerMtok)} / {formatPrice(p.outputPerMtok)}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-[var(--mute)]">Weights</span>
                <span className="font-sans text-[var(--ink)]">
                  {p.openWeights ? "Open" : "Closed"}
                </span>
              </div>
            </div>
            <Link
              href={`/m/${p.slug}`}
              className="mt-2.5 inline-block text-[11px] font-medium text-[var(--ink)] underline underline-offset-2"
            >
              Open details →
            </Link>
          </div>
        ))}
      </div>

      {/* Desktop: compact table */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--mute)]">
              <th className="py-2 pr-4 font-medium">Model</th>
              <th className="px-3 py-2 font-medium">In / Out ($/1M)</th>
              <th className="px-3 py-2 font-medium">Blended</th>
              {hasAnyScore && <th className="px-3 py-2 font-medium">Score</th>}
              {hasAnySpeed && <th className="px-3 py-2 font-medium">Speed (t/s)</th>}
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
                    <CompanyLogo slug={p.companySlug} size={16} />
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
                {hasAnyScore && (
                  <td className="px-3 py-2.5 font-mono text-[var(--ink)]">
                    {p.intelligenceIndex !== null ? p.intelligenceIndex : "—"}
                  </td>
                )}
                {hasAnySpeed && (
                  <td className="px-3 py-2.5 font-mono text-[var(--ink)]">
                    {p.speedTokensPerSec !== null ? `${p.speedTokensPerSec} t/s` : "—"}
                  </td>
                )}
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
                      Details
                    </Link>
                    <button
                      type="button"
                      aria-label={`Remove ${p.name} from compare`}
                      onClick={() => onUnpin(p.slug)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--line)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
                    >
                      ×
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
