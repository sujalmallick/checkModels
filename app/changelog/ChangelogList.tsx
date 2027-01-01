"use client";

import Link from "next/link";
import { useState } from "react";
import type { ChangelogItem, ChangelogKind } from "@/lib/changelog";

type FilterValue = "all" | ChangelogKind;

const FILTER_OPTIONS: Array<{ value: FilterValue; label: string }> = [
  { value: "all", label: "All" },
  { value: "price", label: "Price" },
  { value: "release", label: "Release" },
  { value: "deprecation", label: "Deprecation" },
];

function parseInitialKind(): FilterValue {
  if (typeof window === "undefined") return "all";
  const raw = new URLSearchParams(window.location.search).get("kind")?.trim().toLowerCase();
  if (raw === "price" || raw === "release" || raw === "deprecation") {
    return raw;
  }
  return "all";
}

export function ChangelogList({ items }: { items: ChangelogItem[] }) {
  const [kindFilter, setKindFilter] = useState<FilterValue>(() => parseInitialKind());

  const handleFilterChange = (next: FilterValue) => {
    setKindFilter(next);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (next === "all") {
        params.delete("kind");
      } else {
        params.set("kind", next);
      }
      const qs = params.toString();
      const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
      window.history.replaceState(null, "", url);
    }
  };

  const filtered = kindFilter === "all" ? items : items.filter((item) => item.kind === kindFilter);

  return (
    <div className="mt-6 space-y-4">
      <div
        role="group"
        aria-label="Filter changelog by type"
        className="flex flex-wrap items-center gap-2"
      >
        {FILTER_OPTIONS.map((opt) => {
          const active = kindFilter === opt.value;
          const count =
            opt.value === "all"
              ? items.length
              : items.filter((item) => item.kind === opt.value).length;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => handleFilterChange(opt.value)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
              }`}
            >
              {opt.label}{" "}
              <span className={`font-mono text-[10px] ${active ? "opacity-80" : "opacity-60"}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-6 py-10 text-center text-sm text-[var(--mute)]">
          No {kindFilter === "all" ? "" : `${kindFilter} `}changelog entries found.
        </div>
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {filtered.map((item) => {
            const pct = item.priceChangePct;
            const hasPct = pct !== undefined && pct !== null && pct !== 0;
            return (
              <li
                key={item.id}
                className="flex flex-col gap-1.5 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-[var(--mute)]">{item.happenedAt}</span>
                    <span className="rounded border border-[var(--line)] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[var(--mute)]">
                      {item.kind}
                    </span>
                    {hasPct && (
                      <span
                        title="Blended price change (3:1 input:output ratio)"
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                          pct < 0
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                            : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                        }`}
                      >
                        {pct > 0 ? `+${pct}%` : `${pct}%`} blended
                      </span>
                    )}
                    {item.unverified && (
                      <span
                        title="Extreme price swing (>200%) — verify against provider pricing page"
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-200"
                      >
                        Unverified swing
                      </span>
                    )}
                    {item.kind === "deprecation" && (
                      <span className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-rose-300">
                        {item.deprecationDate ? `Sunset ${item.deprecationDate}` : "Deprecated"}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[var(--ink)]">{item.summary}</p>
                </div>
                <Link
                  href={`/m/${item.modelSlug}`}
                  className="touch-target-44 shrink-0 text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
                >
                  {item.modelName} &rarr;
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
