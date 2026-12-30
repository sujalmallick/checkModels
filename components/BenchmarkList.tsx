import type { BenchmarkScoreItem } from "@/lib/data/types";
import { expandBenchmarkScores } from "@/lib/benchmarks/format";
import { getSafeExternalUrl } from "@/lib/model-display";
import { TermHint } from "@/components/TermHint";

interface BenchmarkListProps {
  scores: BenchmarkScoreItem[];
}

export function BenchmarkList({ scores }: BenchmarkListProps) {
  const expanded = expandBenchmarkScores(scores);

  if (expanded.length === 0) {
    return <p className="text-xs text-[var(--mute)]">No verified benchmark score yet.</p>;
  }

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-[var(--mute)]">
        Source provenance
        <TermHint termId="lab-vs-independent-score" />
      </p>
      <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)]/50">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--line)] text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
              <th scope="col" className="px-3 py-2">
                Benchmark
              </th>
              <th scope="col" className="px-3 py-2">
                Score
              </th>
              <th scope="col" className="px-3 py-2">
                Source
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Date
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {expanded.map((item) => {
              const safeSourceUrl = getSafeExternalUrl(item.sourceUrl);
              return (
                <tr
                  key={item.key}
                  className="align-top transition-colors hover:bg-[var(--surface)]"
                >
                  <td className="px-3 py-2.5 font-medium text-[var(--ink)]">{item.name}</td>
                  <td className="px-3 py-2.5">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-mono font-medium tabular-nums text-[var(--ink)]">
                          {item.scoreLabel}
                        </span>
                        {item.detailNote && (
                          <span className="text-[11px] text-[var(--mute)]">{item.detailNote}</span>
                        )}
                      </div>
                      {item.barPct !== null && (
                        <div
                          aria-hidden="true"
                          className="h-1.5 w-28 max-w-full overflow-hidden rounded-full bg-[var(--paper)]"
                        >
                          <div
                            className="h-full rounded-full bg-[var(--ink)]/80"
                            style={{ width: `${Math.min(100, Math.max(2, item.barPct))}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          item.kind === "independent"
                            ? "border-[var(--ink)]/30 bg-[var(--paper)] text-[var(--ink)]"
                            : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]"
                        }`}
                      >
                        {item.kind === "lab" ? "Lab-reported" : "Independent"}
                      </span>
                      {safeSourceUrl ? (
                        <a
                          href={safeSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-[var(--mute)] underline decoration-[var(--line)] underline-offset-2 hover:text-[var(--ink)]"
                        >
                          {item.publisher}
                        </a>
                      ) : (
                        <span className="text-[11px] text-[var(--mute)]">{item.publisher}</span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-[var(--mute)]">
                    {item.measuredAt}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
