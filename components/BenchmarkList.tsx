import type { BenchmarkScoreItem } from "@/lib/data/types";

interface BenchmarkListProps {
  scores: BenchmarkScoreItem[];
}

export function BenchmarkList({ scores }: BenchmarkListProps) {
  if (scores.length === 0) {
    return <p className="text-xs text-[var(--mute)]">No verified benchmark score yet.</p>;
  }

  return (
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
  );
}
