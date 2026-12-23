import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import { expandBenchmarkScores } from "@/lib/benchmarks/format";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";

interface ModelBenchmarkGraphProps {
  model: ModelItem;
  allModels: ModelItem[];
}

function getPeerStats(benchmarkSlug: string, allModels: ModelItem[]) {
  const vals: Array<{ slug: string; name: string; val: number }> = [];
  for (const m of allModels) {
    const s = m.scores.find((sc) => sc.benchmarkSlug === benchmarkSlug);
    if (s && s.valueNum !== null) {
      vals.push({ slug: m.slug, name: m.name, val: s.valueNum });
    }
  }
  if (vals.length === 0) return null;
  vals.sort((a, b) => b.val - a.val);
  const avg = vals.reduce((acc, v) => acc + v.val, 0) / vals.length;
  const max = vals[0]!;
  return { avg: Math.round(avg * 10) / 10, top: max, count: vals.length };
}

export function ModelBenchmarkGraph({ model, allModels }: ModelBenchmarkGraphProps) {
  const blended = computeBlendedPrice(model.inputPerMtok, model.outputPerMtok);
  const allBlended = allModels
    .map((m) => computeBlendedPrice(m.inputPerMtok, m.outputPerMtok))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const medianBlended =
    allBlended.length > 0 ? (allBlended[Math.floor(allBlended.length / 2)] ?? null) : null;

  const numericScores = model.scores.filter((s) => s.valueNum !== null);
  const parsedBarScores =
    numericScores.length === 0
      ? expandBenchmarkScores(model.scores).filter((s) => s.barPct !== null && s.isPercentage)
      : [];
  const sameCompanyPeers = allModels
    .filter((m) => m.companySlug === model.companySlug && m.intelligenceIndex !== null)
    .sort((a, b) => (b.intelligenceIndex ?? 0) - (a.intelligenceIndex ?? 0))
    .slice(0, 5);

  return (
    <div className="space-y-5">
      {/* Developer Snapshot */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">
            Blended Cost (3:1)
          </p>
          <p className="mt-1 font-mono text-lg font-semibold text-[var(--ink)]">
            {formatPrice(blended)}
            <span className="ml-1 text-xs font-normal text-[var(--mute)]">/1M</span>
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--mute)]">
            {medianBlended !== null
              ? `Catalog median: ${formatPrice(medianBlended)}/1M`
              : "Unpublished"}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">Context Window</p>
          <p className="mt-1 font-mono text-lg font-semibold text-[var(--ink)]">
            {formatTokens(model.contextTokens)}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--mute)]">
            Max output: {formatTokens(model.maxOutputTokens)}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">
            Hosting &amp; Fit
          </p>
          <p className="mt-1 text-sm font-semibold text-[var(--ink)]">
            {model.openWeights ? "Open weights (self-hostable)" : "Hosted API only"}
          </p>
          <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--mute)]">
            {model.bestFor || model.tier}
          </p>
        </div>
      </div>

      {/* Benchmark Bar Chart */}
      {numericScores.length > 0 ? (
        <div className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-[var(--ink)]">
              Capability vs. Catalog Peers
            </h3>
            <span className="text-[11px] text-[var(--mute)]">
              Vertical marker = catalog average
            </span>
          </div>

          <div className="space-y-3.5">
            {numericScores.map((score) => {
              const val = score.valueNum ?? 0;
              const stats = getPeerStats(score.benchmarkSlug, allModels);
              const scaleMax = Math.max(100, stats?.top.val ?? 100, val);
              const pct = Math.min(100, Math.max(2, (val / scaleMax) * 100));
              const avgPct = stats
                ? Math.min(100, Math.max(0, (stats.avg / scaleMax) * 100))
                : null;

              return (
                <div key={score.benchmarkSlug} className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-[var(--ink)]">{score.benchmarkName}</span>
                    <span className="font-mono text-[var(--ink)]">
                      {score.valueText}
                      {stats && (
                        <span className="ml-2 text-[11px] text-[var(--mute)]">
                          (avg {stats.avg} · top {stats.top.val} {stats.top.name})
                        </span>
                      )}
                    </span>
                  </div>

                  <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--paper)]">
                    <div
                      className="h-full rounded-full bg-[var(--ink)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                    {avgPct !== null && (
                      <div
                        aria-hidden="true"
                        title={`Catalog average: ${stats?.avg}`}
                        className="absolute top-0 bottom-0 w-0.5 bg-[var(--mute)]"
                        style={{ left: `${avgPct}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {parsedBarScores.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[var(--ink)]">
                  Capability Scores
                </h3>
                <span className="text-[11px] text-[var(--mute)]">0–100% scale</span>
              </div>

              <div className="space-y-3.5">
                {parsedBarScores.map((score) => {
                  const pct = Math.min(100, Math.max(2, score.barPct ?? 0));
                  return (
                    <div key={score.key} className="space-y-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="font-medium text-[var(--ink)]">{score.name}</span>
                        <span className="font-mono text-[var(--ink)]">
                          {score.scoreLabel}
                          {score.detailNote && (
                            <span className="ml-2 font-sans text-[11px] text-[var(--mute)]">
                              ({score.detailNote})
                            </span>
                          )}
                        </span>
                      </div>

                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--paper)]">
                        <div
                          className="h-full rounded-full bg-[var(--ink)] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {sameCompanyPeers.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[var(--ink)]">
                  Top Scored {model.companyName} Alternatives
                </h3>
                <span className="text-[11px] text-[var(--mute)]">AA Intelligence Index (v3.0)</span>
              </div>
              <div className="space-y-2.5">
                {sameCompanyPeers.map((peer) => {
                  const idx = peer.intelligenceIndex ?? 0;
                  return (
                    <div key={peer.slug} className="space-y-1">
                      <div className="flex items-baseline justify-between text-xs">
                        <Link
                          href={`/m/${peer.slug}`}
                          className="font-medium text-[var(--ink)] underline-offset-2 hover:underline"
                        >
                          {peer.name}
                        </Link>
                        <span className="font-mono text-[var(--mute)]">
                          {idx} ·{" "}
                          {formatPrice(computeBlendedPrice(peer.inputPerMtok, peer.outputPerMtok))}/1M
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--paper)]">
                        <div
                          className="h-full rounded-full bg-[var(--ink)]/80"
                          style={{ width: `${Math.min(100, Math.max(4, idx))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function BenchmarkLeaderboardBars({
  benchmarkSlug,
  models,
}: {
  benchmarkSlug: string;
  models: ModelItem[];
}) {
  const ranked = models
    .map((m) => ({
      model: m,
      score: m.scores.find((s) => s.benchmarkSlug === benchmarkSlug),
    }))
    .filter((item): item is { model: ModelItem; score: NonNullable<typeof item.score> } =>
      Boolean(item.score && item.score.valueNum !== null),
    )
    .sort((a, b) => (b.score.valueNum ?? 0) - (a.score.valueNum ?? 0))
    .slice(0, 8);

  if (ranked.length === 0) return null;
  const maxVal = Math.max(100, ranked[0]?.score.valueNum ?? 100);

  return (
    <div className="mt-3 space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
      {ranked.map(({ model, score }) => {
        const val = score.valueNum ?? 0;
        const pct = Math.min(100, Math.max(4, (val / maxVal) * 100));
        return (
          <div key={model.slug} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <Link
                href={`/m/${model.slug}`}
                className="font-medium text-[var(--ink)] underline-offset-2 hover:underline"
              >
                {model.name}{" "}
                <span className="font-normal text-[var(--mute)]">· {model.companyName}</span>
              </Link>
              <span className="font-mono text-[var(--ink)]">{score.valueText}</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--paper)]">
              <div className="h-full rounded-full bg-[var(--ink)]" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
