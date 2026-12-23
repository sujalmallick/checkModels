"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ModelItem } from "@/lib/data/types";
import { expandBenchmarkScores } from "@/lib/benchmarks/format";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";
import { CompanyLogo } from "@/components/CompanyLogo";
import { TermHint } from "@/components/TermHint";
import { WorkloadCostCalculator } from "@/components/WorkloadCostCalculator";

interface ComparePageClientProps {
  models: ModelItem[];
}

export function ComparePageClient({ models }: ComparePageClientProps) {
  const searchParams = useSearchParams();
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(() => {
    const raw = searchParams.get("models") ?? searchParams.get("compare");
    if (!raw) return [];
    return raw
      .split(",")
      .filter((s) => models.some((m) => m.slug === s))
      .slice(0, 3);
  });
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models.slice(0, 24);
    return models.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.companyName.toLowerCase().includes(q) ||
        (m.apiId && m.apiId.toLowerCase().includes(q)),
    );
  }, [models, query]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedSlugs.length > 0) params.set("models", selectedSlugs.join(","));
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [selectedSlugs]);

  const selectedModels = useMemo(
    () =>
      selectedSlugs
        .map((slug) => models.find((m) => m.slug === slug))
        .filter((m): m is ModelItem => Boolean(m)),
    [models, selectedSlugs],
  );

  const toggleSlug = (slug: string) => {
    setSelectedSlugs((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= 3) return prev;
      return [...prev, slug];
    });
  };

  const handleCopyLink = () => {
    void navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] pb-6">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Compare models ({selectedModels.length}/3)
          </h1>
          <p className="mt-1 text-sm text-[var(--mute)]">
            Pick up to three models to compare side by side. Selection is saved in the URL.
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopyLink}
          className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs font-medium hover:border-[var(--ink)]"
        >
          {copied ? "Link copied ✓" : "Copy share link"}
        </button>
      </div>

      {/* Model picker */}
      <section aria-label="Select models to compare" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            Search and choose up to 3 models
          </p>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search models or providers..."
            aria-label="Search models to compare"
            className="w-full max-w-xs rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--mute)] focus:border-[var(--ink)] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {filteredModels.map((m) => {
            const active = selectedSlugs.includes(m.slug);
            const disabled = !active && selectedSlugs.length >= 3;
            return (
              <button
                key={m.slug}
                type="button"
                disabled={disabled}
                onClick={() => toggleSlug(m.slug)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  active
                    ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-40"
                }`}
              >
                <CompanyLogo slug={m.companySlug} size={13} />
                <span>{m.name}</span>
              </button>
            );
          })}
        </div>
        {!query.trim() && models.length > 24 && (
          <p className="text-xs text-[var(--mute)]">
            Showing 24 of {models.length} models — search to filter all
          </p>
        )}
        {query.trim() && filteredModels.length === 0 && (
          <p className="text-xs text-[var(--mute)]">
            No models match &ldquo;{query.trim()}&rdquo;.
          </p>
        )}
      </section>

      {/* Comparison table */}
      {selectedModels.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-6 py-12 text-center">
          <p className="font-display text-base font-medium text-[var(--ink)]">
            No models selected yet
          </p>
          <p className="mt-1 text-sm text-[var(--mute)]">
            Search or pick up to 3 models above to compare pricing, context window, and benchmarks
            side by side.
          </p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line)]">
                  <th className="py-3 pr-4 text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                    Attribute
                  </th>
                  {selectedModels.map((m) => (
                    <th key={m.slug} className="min-w-[180px] py-3 pr-4">
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/m/${m.slug}`}
                          className="font-display inline-flex items-center gap-2 text-base font-semibold hover:underline"
                        >
                          <CompanyLogo slug={m.companySlug} size={16} />
                          <span>{m.name}</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => toggleSlug(m.slug)}
                          aria-label={`Remove ${m.name} from comparison`}
                          className="touch-target-44 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--line)] text-xs text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                        >
                          &times;
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">Company</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4">
                      {m.companyName}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">API ID</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono text-xs">
                      {m.apiId ?? "—"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Input / Output (1M tokens)
                    <TermHint termId="input-vs-output-price" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono">
                      {formatPrice(m.inputPerMtok)} / {formatPrice(m.outputPerMtok)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Blended (3:1)
                    <TermHint termId="blended-price" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono">
                      {formatPrice(computeBlendedPrice(m.inputPerMtok, m.outputPerMtok))}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Context window
                    <TermHint termId="context-window" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono">
                      {formatTokens(m.contextTokens)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Max output
                    <TermHint termId="tokens" label="Tokens" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono">
                      {formatTokens(m.maxOutputTokens)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Intelligence Index
                    <TermHint termId="intelligence-index" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono">
                      {m.intelligenceIndex !== null && m.intelligenceIndex !== undefined
                        ? m.intelligenceIndex
                        : "No score"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Output speed
                    <TermHint termId="tokens-per-second" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono">
                      {m.speedTokensPerSec !== null && m.speedTokensPerSec !== undefined
                        ? `${Math.round(m.speedTokensPerSec)} tok/s`
                        : "No score"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    First-token latency
                    <TermHint termId="ttft" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono">
                      {m.ttftSeconds !== null && m.ttftSeconds !== undefined
                        ? `${m.ttftSeconds.toFixed(2)}s`
                        : "No score"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">
                    Access & license
                    <TermHint termId="open-weights" />
                  </td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4">
                      {m.openWeights ? `Open weights (${m.license ?? "Unknown"})` : "API only"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">Parameters</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 font-mono">
                      {m.parameterCountB !== null ? `${m.parameterCountB}B` : "Not published"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 text-xs text-[var(--mute)]">Best for</td>
                  {selectedModels.map((m) => (
                    <td key={m.slug} className="py-3 pr-4 text-xs text-[var(--mute)]">
                      {m.bestFor}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 align-top text-xs text-[var(--mute)]">
                    Benchmarks
                    <TermHint termId="benchmark" />
                  </td>
                  {selectedModels.map((m) => {
                    const expanded = expandBenchmarkScores(m.scores);
                    // Deduplicate AA Index if both aa-intelligence-index and seed-reported-notes exist
                    const hasParsedAa = expanded.some(
                      (b) =>
                        b.benchmarkSlug === "seed-reported-notes" &&
                        /^artificial analysis(?:\s+intelligence)?\s+index$/i.test(b.name),
                    );
                    const highlights = expanded.filter(
                      (b) => !(hasParsedAa && b.benchmarkSlug === "aa-intelligence-index"),
                    );

                    return (
                      <td key={m.slug} className="py-3 pr-4 align-top">
                        {highlights.length > 0 ? (
                          <ul className="space-y-1.5 text-xs">
                            {highlights.map((b) => (
                              <li key={b.key} className="space-y-0.5">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[var(--mute)]">{b.name}</span>
                                  <span className="font-mono font-medium tabular-nums text-[var(--ink)]">
                                    {b.scoreLabel}
                                  </span>
                                </div>
                                {b.barPct !== null && (
                                  <div
                                    aria-hidden="true"
                                    className="h-1 w-full overflow-hidden rounded-full bg-[var(--paper)]"
                                  >
                                    <div
                                      className="h-full rounded-full bg-[var(--ink)]/75"
                                      style={{ width: `${Math.min(100, Math.max(2, b.barPct))}%` }}
                                    />
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        ) : m.intelligenceIndex !== null && m.intelligenceIndex !== undefined ? (
                          <span className="font-mono text-xs text-[var(--ink)]">
                            AA Index: {m.intelligenceIndex}
                          </span>
                        ) : (
                          <span className="text-xs text-[var(--mute)]">No benchmark data</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>

          <section aria-labelledby="cost-calculator-heading">
            <WorkloadCostCalculator models={selectedModels} />
          </section>
        </>
      )}
    </div>
  );
}
