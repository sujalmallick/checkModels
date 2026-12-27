import type { ModelPriceHistoryPoint } from "@/lib/data/types";
import { formatPrice } from "@/lib/pricing";

interface ModelPriceHistoryChartProps {
  history: ModelPriceHistoryPoint[];
}

export function ModelPriceHistoryChart({ history }: ModelPriceHistoryChartProps) {
  const numericPoints = history.filter((p) => p.inputPerMtok !== null || p.outputPerMtok !== null);

  if (numericPoints.length < 2) {
    return (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)]/60 px-4 py-3 text-xs text-[var(--mute)]">
        {numericPoints.length === 1
          ? `1 recorded price point since ${numericPoints[0]!.effectiveFrom}. Future approved price updates appear here automatically as a step chart.`
          : "No verified price points recorded yet."}
      </div>
    );
  }

  const W = 640;
  const H = 176;
  const pad = { top: 18, right: 20, bottom: 28, left: 52 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;

  const vals: number[] = [];
  for (const p of numericPoints) {
    if (p.inputPerMtok !== null) vals.push(p.inputPerMtok);
    if (p.outputPerMtok !== null) vals.push(p.outputPerMtok);
  }
  const maxVal = Math.max(...vals, 0.01);
  const yMax = maxVal * 1.15;

  const xAt = (idx: number) =>
    pad.left +
    (numericPoints.length === 1 ? innerW / 2 : (idx / (numericPoints.length - 1)) * innerW);
  const yAt = (val: number) => pad.top + innerH - (val / yMax) * innerH;

  function buildStepPath(getter: (p: ModelPriceHistoryPoint) => number | null): string {
    const pts = numericPoints
      .map((p, i) => ({ x: xAt(i), y: getter(p) }))
      .filter((pt): pt is { x: number; y: number } => pt.y !== null);
    if (pts.length === 0) return "";
    let d = `M ${pts[0]!.x.toFixed(1)} ${yAt(pts[0]!.y).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const currX = pts[i]!.x.toFixed(1);
      const currY = yAt(pts[i]!.y).toFixed(1);
      d += ` H ${currX} V ${currY}`;
    }
    return d;
  }

  const outputPath = buildStepPath((p) => p.outputPerMtok);
  const inputPath = buildStepPath((p) => p.inputPerMtok);
  const yTicks = [0, yMax / 2, yMax];

  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mute)]">
        <span className="font-medium text-[var(--ink)]">Price trajectory ($ / 1M tokens)</span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 bg-[var(--ink)]" aria-hidden="true" />
            Output
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-3.5 border-t border-dashed border-[var(--mute)]"
              aria-hidden="true"
            />
            Input
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Step chart of historical input and output token prices"
        className="h-auto w-full overflow-visible"
      >
        {yTicks.map((tick, idx) => {
          const y = yAt(tick);
          return (
            <g key={idx}>
              <line
                x1={pad.left}
                x2={W - pad.right}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity="0.12"
                strokeDasharray="3 3"
              />
              <text
                x={pad.left - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-[var(--mute)] font-mono text-[10px]"
              >
                {formatPrice(yMax < 0.05 ? Number(tick.toFixed(4)) : Number(tick.toFixed(2)))}
              </text>
            </g>
          );
        })}

        {inputPath && (
          <path
            d={inputPath}
            fill="none"
            stroke="var(--mute)"
            strokeWidth="1.75"
            strokeDasharray="4 3"
          />
        )}
        {outputPath && <path d={outputPath} fill="none" stroke="var(--ink)" strokeWidth="2.25" />}

        {numericPoints.map((p, i) => {
          const cx = xAt(i);
          const pointSummary = `${p.effectiveFrom}: ${formatPrice(p.inputPerMtok)} in / ${formatPrice(p.outputPerMtok)} out per 1M`;
          return (
            <g key={p.id}>
              <title>{pointSummary}</title>
              {p.outputPerMtok !== null && (
                <circle cx={cx} cy={yAt(p.outputPerMtok)} r="3.5" fill="var(--ink)">
                  <title>{pointSummary}</title>
                </circle>
              )}
              {p.inputPerMtok !== null && (
                <circle cx={cx} cy={yAt(p.inputPerMtok)} r="2.75" fill="var(--mute)">
                  <title>{pointSummary}</title>
                </circle>
              )}
              {(i === 0 || i === numericPoints.length - 1 || numericPoints.length <= 5) && (
                <text
                  x={cx}
                  y={H - 6}
                  textAnchor={i === 0 ? "start" : i === numericPoints.length - 1 ? "end" : "middle"}
                  className="fill-[var(--mute)] font-mono text-[10px]"
                >
                  {p.effectiveFrom}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
