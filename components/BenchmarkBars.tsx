import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import { expandBenchmarkScores } from "@/lib/benchmarks/format";
import { computeBlendedPrice, formatPrice } from "@/lib/pricing";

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
  const numericScores = model.scores.filter((s) => s.valueNum !== null);
  const parsedBarScores =
    numericScores.length === 0
      ? expandBenchmarkScores(model.scores).filter((s) => s.barPct !== null && s.isPercentage)
      : [];

  const supportsTextChatPeers =
    model.modalitiesOut.includes("text") &&
    !model.modalitiesOut.includes("image") &&
    !model.modalitiesOut.includes("video");

  const sameCompanyPeers = supportsTextChatPeers
    ? allModels
        .filter(
          (m) =>
            m.slug !== model.slug &&
            m.companySlug === model.companySlug &&
            (m.status ?? "active") === "active" &&
            m.intelligenceIndex !== null &&
            m.modalitiesOut.includes("text") &&
            !m.modalitiesOut.includes("image") &&
            !m.modalitiesOut.includes("video"),
        )
        .sort((a, b) => (b.intelligenceIndex ?? 0) - (a.intelligenceIndex ?? 0))
        .slice(0, 5)
    : [];

  if (numericScores.length === 0 && parsedBarScores.length === 0 && sameCompanyPeers.length === 0) {
    return null;
  }

  return (
    <div className="space-y-5">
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
                <span className="text-[11px] text-[var(--mute)]">AA Intelligence Index</span>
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
                          {formatPrice(computeBlendedPrice(peer.inputPerMtok, peer.outputPerMtok))}
                          /1M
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

function safeExternalHref(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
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
  const unit = ranked.find((r) => r.score.unit)?.score.unit ?? null;
  const kinds = new Set(ranked.map((r) => r.score.kind));
  const kindLabel =
    kinds.size === 1
      ? kinds.has("independent")
        ? "Independent"
        : "Lab-reported"
      : "Mixed (Independent & Lab-reported)";

  return (
    <div className="mt-3 space-y-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2 text-[11px] text-[var(--mute)]">
        <span className="font-medium text-[var(--ink)]">{kindLabel}</span>
        <span className="font-mono">
          Scale: 0–{Math.round(maxVal)}
          {unit ? ` ${unit}` : " (points)"}
        </span>
      </div>
      {ranked.map(({ model, score }) => {
        const val = score.valueNum ?? 0;
        const pct = Math.min(100, Math.max(0, (val / maxVal) * 100));
        const href = safeExternalHref(score.sourceUrl);
        return (
          <div key={model.slug} className="space-y-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div className="min-w-0">
                <Link
                  href={`/m/${model.slug}`}
                  className="font-medium text-[var(--ink)] underline-offset-2 hover:underline"
                >
                  {model.name}{" "}
                  <span className="font-normal text-[var(--mute)]">· {model.companyName}</span>
                </Link>
                <span className="ml-2 text-[10px] text-[var(--mute)]">
                  {score.kind === "independent" ? "Independent" : "Lab-reported"}
                  {score.measuredAt ? ` · ${score.measuredAt}` : ""}
                  {href && (
                    <>
                      {" · "}
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2 hover:text-[var(--ink)]"
                      >
                        Source ↗
                      </a>
                    </>
                  )}
                </span>
              </div>
              <span className="shrink-0 font-mono text-[var(--ink)]">
                {score.valueText}
                {score.unit && !score.valueText.includes(score.unit) ? ` ${score.unit}` : ""}
              </span>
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
