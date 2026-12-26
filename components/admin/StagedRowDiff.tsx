import type { LiveModelSnapshot } from "@/lib/db/staging-review";

interface StagedRowDiffProps {
  entity: string;
  payload: Record<string, unknown>;
  live: LiveModelSnapshot | null;
}

function fmtPrice(val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  return `$${num}`;
}

function fmtMeasuredDate(val: unknown): string {
  if (val === null || val === undefined || String(val).trim() === "") return "—";
  const d = new Date(String(val));
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : String(val);
}

function fmtTokens(val: unknown): string {
  if (val === null || val === undefined) return "—";
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return "—";
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(num / 1_000)}K`;
}

export function StagedRowDiff({ entity, payload, live }: StagedRowDiffProps) {
  const aa =
    payload.aaScores && typeof payload.aaScores === "object"
      ? (payload.aaScores as Record<string, unknown>)
      : null;

  const isPriceJump = payload.reason === "price_jump_guardrail";

  const hasFlatScore =
    entity === "score" &&
    (payload.benchmarkSlug != null || payload.valueText != null || payload.valueNum != null);

  return (
    <div className="mt-3 space-y-2.5">
      {isPriceJump && (
        <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          Flagged by guardrail: price changed by more than 3&times; compared to live value.
        </p>
      )}
      {typeof payload.policyNote === "string" && payload.policyNote.trim() && (
        <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          {payload.policyNote}
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--paper)]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--line)] text-[var(--mute)]">
            <tr>
              <th className="px-3 py-2 font-medium">Field</th>
              <th className="px-3 py-2 font-medium">On site now</th>
              <th className="px-3 py-2 font-medium">Proposed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)] font-mono">
            {(entity === "model" || entity === "price") && (
              <>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Input price (/1M)</td>
                  <td className="px-3 py-2 text-[var(--mute)]">
                    {live ? fmtPrice(live.inputPerMtok) : "Not on site"}
                  </td>
                  <td className="px-3 py-2 text-[var(--ink)]">{fmtPrice(payload.inputPerMtok)}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Output price (/1M)</td>
                  <td className="px-3 py-2 text-[var(--mute)]">
                    {live ? fmtPrice(live.outputPerMtok) : "Not on site"}
                  </td>
                  <td className="px-3 py-2 text-[var(--ink)]">{fmtPrice(payload.outputPerMtok)}</td>
                </tr>
              </>
            )}

            {entity === "model" && (
              <>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Context window</td>
                  <td className="px-3 py-2 text-[var(--mute)]">
                    {live ? fmtTokens(live.contextTokens) : "Not on site"}
                  </td>
                  <td className="px-3 py-2 text-[var(--ink)]">
                    {fmtTokens(payload.contextTokens)}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Max output</td>
                  <td className="px-3 py-2 text-[var(--mute)]">
                    {live ? fmtTokens(live.maxOutputTokens) : "Not on site"}
                  </td>
                  <td className="px-3 py-2 text-[var(--ink)]">
                    {fmtTokens(payload.maxOutputTokens)}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Company / API ID</td>
                  <td className="px-3 py-2 text-[var(--mute)]">
                    {live ? `${live.status}` : "Not on site"}
                  </td>
                  <td className="px-3 py-2 text-[var(--ink)]">
                    {String(payload.companySlug ?? "—")} / {String(payload.apiId ?? "—")}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Weights</td>
                  <td className="px-3 py-2 text-[var(--mute)]">—</td>
                  <td className="px-3 py-2 text-[var(--ink)]">
                    {payload.openWeights ? "Open weights" : "API / closed"}
                  </td>
                </tr>
              </>
            )}

            {hasFlatScore && (
              <>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Benchmark</td>
                  <td className="px-3 py-2 text-[var(--mute)]">Staged only</td>
                  <td className="px-3 py-2 text-[var(--ink)]">
                    {String(payload.benchmarkSlug ?? "—")}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Score</td>
                  <td className="px-3 py-2 text-[var(--mute)]">Not published</td>
                  <td className="px-3 py-2 text-[var(--ink)]">
                    {String(payload.valueText ?? payload.valueNum ?? "—")}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--mute)]">Measured date</td>
                  <td className="px-3 py-2 text-[var(--mute)]">—</td>
                  <td className="px-3 py-2 text-[var(--ink)]">
                    {fmtMeasuredDate(payload.measuredAt)}
                  </td>
                </tr>
              </>
            )}

            {aa && (
              <tr>
                <td className="px-3 py-2 font-sans text-[var(--mute)]">AA Metrics</td>
                <td className="px-3 py-2 text-[var(--mute)]">Staged only</td>
                <td className="px-3 py-2 text-[var(--ink)]">
                  II: {String(aa.intelligenceIndex ?? "—")} · Coding:{" "}
                  {String(aa.codingIndex ?? "—")} · Agentic: {String(aa.agenticIndex ?? "—")} ·
                  Speed:{" "}
                  {aa.outputTokensPerSec != null ? `${String(aa.outputTokensPerSec)} tok/s` : "—"} ·
                  TTFT: {aa.ttftSeconds != null ? `${String(aa.ttftSeconds)}s` : "—"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <details className="text-[11px] text-[var(--mute)]">
        <summary className="cursor-pointer select-none hover:text-[var(--ink)]">
          Raw JSON payload
        </summary>
        <pre className="mt-2 overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 font-mono text-[11px] leading-relaxed text-[var(--mute)]">
          {JSON.stringify(payload, null, 2)}
        </pre>
      </details>
    </div>
  );
}
