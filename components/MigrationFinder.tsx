"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import { findDropInAlternatives } from "@/lib/migration";
import { formatUsd } from "@/lib/calculator";
import { CompanyLogo } from "@/components/CompanyLogo";

interface MigrationFinderProps {
  model: ModelItem;
  allModels: ModelItem[];
}

export function MigrationFinder({ model, allModels }: MigrationFinderProps) {
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const alternatives = useMemo(
    () => findDropInAlternatives(model, allModels, 3),
    [model, allModels],
  );

  if (alternatives.length === 0) return null;

  const handleCopyId = async (slug: string, apiId: string) => {
    try {
      await navigator.clipboard.writeText(apiId);
      setCopiedSlug(slug);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopiedSlug(null), 1500);
    } catch {
      setCopiedSlug(null);
    }
  };

  return (
    <section
      aria-labelledby="migration-finder-heading"
      className="mt-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="migration-finder-heading" className="font-display text-base font-semibold">
            Lower-cost drop-in swaps
          </h2>
          <p className="mt-0.5 text-xs text-[var(--mute)]">
            Active models matching the same modalities and at least as much context (Chat preset).
          </p>
        </div>
      </div>

      <ul className="mt-3 divide-y divide-[var(--line)]">
        {alternatives.map((alt) => (
          <li
            key={alt.model.slug}
            className="flex flex-col gap-2 py-3 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CompanyLogo slug={alt.model.companySlug} size={14} />
                <Link
                  href={`/m/${alt.model.slug}`}
                  className="font-display text-sm font-semibold text-[var(--ink)] hover:underline"
                >
                  {alt.model.name}
                </Link>
                {alt.savingsUsd !== null && alt.savingsUsd > 0 && (
                  <span className="font-mono text-[11px] font-medium text-emerald-300">
                    Save {formatUsd(alt.savingsUsd)}/mo
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[var(--mute)]">{alt.reasons.join(" · ")}</p>
              {model.apiId && alt.model.apiId && (
                <p className="mt-1 font-mono text-[11px] text-[var(--mute)]">
                  {model.apiId} &rarr; <span className="text-[var(--ink)]">{alt.model.apiId}</span>
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {alt.model.apiId && (
                <button
                  type="button"
                  onClick={() => handleCopyId(alt.model.slug, alt.model.apiId!)}
                  className="min-h-[34px] rounded-full border border-[var(--line)] bg-[var(--paper)] px-3 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                >
                  {copiedSlug === alt.model.slug ? "Copied" : "Copy ID"}
                </button>
              )}
              <Link
                href={`/compare?models=${encodeURIComponent(model.slug)},${encodeURIComponent(alt.model.slug)}`}
                className="inline-flex min-h-[34px] items-center rounded-full border border-[var(--line)] px-3 text-[11px] font-medium text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
              >
                Compare &rarr;
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
