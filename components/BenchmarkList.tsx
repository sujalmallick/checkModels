import type { BenchmarkScoreItem } from "@/lib/data/types";
import { TermHint } from "@/components/TermHint";

interface BenchmarkListProps {
  scores: BenchmarkScoreItem[];
}

export function BenchmarkList({ scores }: BenchmarkListProps) {
  if (scores.length === 0) {
    return <p className="text-xs text-[var(--mute)]">No verified benchmark score yet.</p>;
  }

  return (
    <div className="space-y-1.5">
      <p className="text-[11px] text-[var(--mute)]">
        Source provenance
        <TermHint termId="lab-vs-independent-score" />
      </p>
      <ul className="space-y-1.5 text-xs">
      {scores.map((score) => (
        <li
          key={`${score.benchmarkSlug}-${score.measuredAt}`}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"
        >
          <span className="font-medium text-[var(--ink)]">
            {score.benchmarkName}: <span className="font-mono tabular-nums">{score.valueText}</span>
          </span>
          <span className="text-[var(--mute)]">
            {score.kind === "lab" ? "Lab-reported" : "Independent"} ·{" "}
            <a
              href={score.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="underline decoration-[var(--line)] underline-offset-2 hover:text-[var(--ink)]"
            >
              {score.publisher}
            </a>{" "}
            ({score.measuredAt})
          </span>
        </li>
      ))}
      </ul>
    </div>
  );
}
