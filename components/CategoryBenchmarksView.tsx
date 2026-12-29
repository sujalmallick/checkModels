"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CompanyLogo } from "@/components/CompanyLogo";
import { getCompanyPalette } from "@/lib/brand";
import type { ModelItem } from "@/lib/data/types";
import { computeBlendedPrice, formatPrice } from "@/lib/pricing";
import { LIVEBENCH_CATEGORY_MAP, LIVEBENCH_SOURCE_URL } from "@/lib/benchmarks/livebench-constants";

interface CategoryBenchmarksViewProps {
  models: ModelItem[];
}

export function computeSnapshotDateLabel(dates: readonly string[]): string {
  const valid = dates
    .map((d) => d.trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  if (valid.length === 0) return "—";
  const oldest = valid[0]!;
  const newest = valid[valid.length - 1]!;
  return oldest === newest ? newest : `${oldest}–${newest}`;
}

export function CategoryBenchmarksView({ models }: CategoryBenchmarksViewProps) {
  const availableCategories = useMemo(() => {
    return LIVEBENCH_CATEGORY_MAP.filter((cat) =>
      models.some((m) => m.scores.some((s) => s.benchmarkSlug === cat.slug && s.valueNum !== null)),
    );
  }, [models]);

  const [activeSlug, setActiveSlug] = useState<string>(
    () => availableCategories[0]?.slug ?? "livebench-overall",
  );
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = availableCategories.length;
    if (count < 2) return;
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % count;
    else if (e.key === "ArrowLeft") nextIndex = (index - 1 + count) % count;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = count - 1;
    if (nextIndex === null) return;
    e.preventDefault();
    const nextCat = availableCategories[nextIndex];
    if (!nextCat) return;
    setActiveSlug(nextCat.slug);
    tabRefs.current[nextCat.slug]?.focus();
  };

  const resolvedSlug = availableCategories.some((c) => c.slug === activeSlug)
    ? activeSlug
    : (availableCategories[0]?.slug ?? null);

  const activeCategory = availableCategories.find((c) => c.slug === resolvedSlug) ?? null;

  const rankedRows = useMemo(() => {
    if (!resolvedSlug) return [];
    const list: Array<{
      model: ModelItem;
      score: number;
      measuredAt: string;
      blended: number | null;
    }> = [];
    for (const model of models) {
      const s = model.scores.find(
        (sc) => sc.benchmarkSlug === resolvedSlug && sc.valueNum !== null,
      );
      if (!s || s.valueNum === null) continue;
      list.push({
        model,
        score: s.valueNum,
        measuredAt: s.measuredAt,
        blended: computeBlendedPrice(model.inputPerMtok, model.outputPerMtok),
      });
    }
    return list.sort((a, b) => b.score - a.score);
  }, [models, resolvedSlug]);

  if (availableCategories.length === 0) {
    return (
      <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-sm">
        <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
          Category benchmarks (Agentic Coding, Coding, Reasoning)
        </h2>
        <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[var(--mute)]">
          Independent category benchmarks are currently unavailable and will appear here after the
          next verified snapshot refresh. Scores are sourced from{" "}
          <a
            href={LIVEBENCH_SOURCE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--ink)] underline underline-offset-2"
          >
            LiveBench (Apache-2.0) ↗
          </a>{" "}
          and never guessed.
        </p>
      </section>
    );
  }

  const scatterRows = rankedRows.filter((r) => r.blended !== null && r.blended > 0);
  const minPrice = scatterRows.length > 0 ? Math.min(...scatterRows.map((r) => r.blended!)) : 0.1;
  const maxPrice = scatterRows.length > 0 ? Math.max(...scatterRows.map((r) => r.blended!)) : 20;
  const minScore =
    scatterRows.length > 0 ? Math.max(0, Math.min(...scatterRows.map((r) => r.score)) - 5) : 0;
  const maxPlotScore =
    scatterRows.length > 0 ? Math.min(100, Math.max(...scatterRows.map((r) => r.score)) + 4) : 100;

  const logMin = Math.log10(Math.max(0.01, minPrice * 0.75));
  const logMax = Math.log10(Math.max(0.1, maxPrice * 1.35));
  const snapshotDateLabel = computeSnapshotDateLabel(rankedRows.map((r) => r.measuredAt));

  return (
    <section aria-label="Category benchmarks" className="space-y-4">
      {/* Minimal underline category tabs */}
      <div
        role="tablist"
        aria-label="Benchmark categories"
        className="flex items-center gap-1 overflow-x-auto border-b border-[var(--line)]"
      >
        {availableCategories.map((cat, index) => {
          const selected = cat.slug === resolvedSlug;
          return (
            <button
              key={cat.slug}
              id={`bench-tab-${cat.slug}`}
              ref={(el) => {
                tabRefs.current[cat.slug] = el;
              }}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`bench-panel-${cat.slug}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveSlug(cat.slug)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={`shrink-0 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ink)] ${
                selected
                  ? "border-[var(--ink)] text-[var(--ink)]"
                  : "border-transparent text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {activeCategory && <p className="text-xs text-[var(--mute)]">{activeCategory.description}</p>}

      {/* 2-panel minimal view: Score vs Cost scatter + Ranked horizontal bars */}
      <div
        id={`bench-panel-${resolvedSlug}`}
        role="tabpanel"
        aria-labelledby={`bench-tab-${resolvedSlug}`}
        className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2"
      >
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="mb-2 flex items-center justify-between text-xs">
            <h3 className="font-display font-semibold text-[var(--ink)]">Score vs. blended cost</h3>
            <span className="text-[10px] text-[var(--mute)]">
              Top-left = higher score, lower cost
            </span>
          </div>
          {scatterRows.length < 2 ? (
            <p className="py-12 text-center text-xs text-[var(--mute)]">
              Not enough priced models for scatter plot in this category.
            </p>
          ) : (
            <svg
              viewBox="0 0 380 230"
              role="group"
              className="block w-full"
              aria-label="Score vs cost scatter"
            >
              <line x1="38" y1="200" x2="366" y2="200" stroke="var(--line)" />
              <line x1="38" y1="14" x2="38" y2="200" stroke="var(--line)" />
              <line x1="38" y1="107" x2="366" y2="107" stroke="var(--line)" strokeDasharray="3 3" />
              <text x="42" y="218" className="fill-[var(--mute)] font-mono text-[9px]">
                {formatPrice(minPrice)}
              </text>
              <text x="202" y="218" textAnchor="middle" className="fill-[var(--mute)] text-[9px]">
                Blended $/1M (log)
              </text>
              <text
                x="366"
                y="218"
                textAnchor="end"
                className="fill-[var(--mute)] font-mono text-[9px]"
              >
                {formatPrice(maxPrice)}
              </text>
              <text
                x="32"
                y="20"
                textAnchor="end"
                className="fill-[var(--mute)] font-mono text-[9px]"
              >
                {Math.round(maxPlotScore)}
              </text>
              <text
                x="32"
                y="110"
                textAnchor="end"
                className="fill-[var(--mute)] font-mono text-[9px]"
              >
                {Math.round((minScore + maxPlotScore) / 2)}
              </text>
              <text
                x="32"
                y="200"
                textAnchor="end"
                className="fill-[var(--mute)] font-mono text-[9px]"
              >
                {Math.round(minScore)}
              </text>
              {scatterRows.map((row) => {
                const cx = Math.max(
                  42,
                  Math.min(
                    362,
                    38 + ((Math.log10(row.blended!) - logMin) / (logMax - logMin)) * 328,
                  ),
                );
                const cy = Math.max(
                  18,
                  Math.min(
                    196,
                    200 - ((row.score - minScore) / Math.max(1, maxPlotScore - minScore)) * 186,
                  ),
                );
                const color = getCompanyPalette(row.model.companySlug).accent;
                const label = `${row.model.name}: ${row.score.toFixed(1)}, ${formatPrice(row.blended)} per 1M`;
                return (
                  <Link
                    key={row.model.slug}
                    href={`/m/${row.model.slug}`}
                    aria-label={label}
                    className="focus:outline-none focus-visible:outline-2 focus-visible:outline-[var(--ink)]"
                  >
                    <g>
                      <title>{label}</title>
                      <circle cx={cx} cy={cy} r={12} fill="transparent" />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={5}
                        fill={color}
                        stroke="var(--paper)"
                        strokeWidth={1.25}
                      />
                    </g>
                  </Link>
                );
              })}
            </svg>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="mb-2 flex items-center justify-between text-xs">
            <h3 className="font-display font-semibold text-[var(--ink)]">Ranked leaderboard</h3>
            <span className="font-mono text-[10px] text-[var(--mute)]">0–100 scale</span>
          </div>
          <div className="space-y-2">
            {rankedRows.slice(0, 10).map((row) => {
              const clampedScore = Math.max(0, Math.min(100, row.score));
              const pct = Math.round((clampedScore / 100) * 100);
              const color = getCompanyPalette(row.model.companySlug).accent;
              return (
                <Link
                  key={row.model.slug}
                  href={`/m/${row.model.slug}`}
                  className="block rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--paper)]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <CompanyLogo slug={row.model.companySlug} size={14} />
                      <span className="truncate font-medium text-[var(--ink)]">
                        {row.model.name}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ink)]">
                      {row.score.toFixed(1)}
                      {row.blended !== null && (
                        <span className="ml-2 text-[var(--mute)]">{formatPrice(row.blended)}</span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--paper)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, backgroundColor: color }}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
          {rankedRows.length > 10 && (
            <p className="mt-2 px-2 text-[11px] text-[var(--mute)]">
              Showing top 10 of {rankedRows.length} scored models in this category.
            </p>
          )}
        </div>
      </div>

      <p className="text-[11px] text-[var(--mute)]">
        Source:{" "}
        <a
          href={LIVEBENCH_SOURCE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--ink)] underline underline-offset-2"
        >
          LiveBench (Apache-2.0) ↗
        </a>{" "}
        · Independent evaluation · Snapshot {snapshotDateLabel}
      </p>
    </section>
  );
}
