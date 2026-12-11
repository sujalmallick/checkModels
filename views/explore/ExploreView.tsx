"use client";

import type { ModelItem } from "@/lib/data/types";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";
import { CompanyLogo } from "@/components/CompanyLogo";

interface ExploreViewProps {
  models: ModelItem[];
  onSelectModel: (slug: string) => void;
}

const COMPANY_COLORS: Record<string, string> = {
  anthropic: "#D97757",
  openai: "#10A37F",
  google: "#3186FF",
  deepseek: "#4D6BFE",
  meta: "#0082FB",
  mistral: "#FA500F",
  xai: "#1F2228",
  cohere: "#39594D",
  qwen: "#6950EF",
  perplexity: "#1FB8CD",
};

export function ExploreView({ models, onSelectModel }: ExploreViewProps) {
  const plotted = models
    .map((m) => ({
      model: m,
      blended: computeBlendedPrice(m.inputPerMtok, m.outputPerMtok),
      context: m.contextTokens,
    }))
    .filter(
      (item): item is { model: ModelItem; blended: number; context: number } =>
        item.blended !== null && item.blended > 0 && item.context !== null && item.context > 0,
    );

  const unplotted = models.filter(
    (m) =>
      computeBlendedPrice(m.inputPerMtok, m.outputPerMtok) === null || m.contextTokens === null,
  );

  const minLogX = Math.log10(0.1);
  const maxLogX = Math.log10(40);
  const minLogY = Math.log10(64_000);
  const maxLogY = Math.log10(1_500_000);

  const width = 800;
  const height = 420;
  const pad = { top: 28, right: 110, bottom: 48, left: 64 };

  const xPos = (price: number) => {
    const clamped = Math.min(Math.max(Math.log10(price), minLogX), maxLogX);
    const ratio = (clamped - minLogX) / (maxLogX - minLogX);
    return pad.left + ratio * (width - pad.left - pad.right);
  };

  const yPos = (ctx: number) => {
    const clamped = Math.min(Math.max(Math.log10(ctx), minLogY), maxLogY);
    const ratio = (clamped - minLogY) / (maxLogY - minLogY);
    return height - pad.bottom - ratio * (height - pad.top - pad.bottom);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-6 sm:px-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-2xl font-semibold">Explore: Price vs. Context</h2>
          <p className="text-xs text-[var(--mute)]">
            Blended 3:1 price per 1M tokens (log scale) vs. context window. Click any model to open
            details.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[560px]"
          role="img"
          aria-label="Scatter plot of blended price vs context window"
        >
          {/* Grid lines */}
          {[0.2, 1, 5, 20].map((tick) => {
            const x = xPos(tick);
            return (
              <g key={`x-${tick}`}>
                <line
                  x1={x}
                  y1={pad.top}
                  x2={x}
                  y2={height - pad.bottom}
                  stroke="var(--line)"
                  strokeDasharray="3 3"
                />
                <text
                  x={x}
                  y={height - pad.bottom + 20}
                  textAnchor="middle"
                  fill="var(--mute)"
                  fontSize="11"
                >
                  ${tick}
                </text>
              </g>
            );
          })}

          {[128_000, 200_000, 1_000_000].map((tick) => {
            const y = yPos(tick);
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={width - pad.right}
                  y2={y}
                  stroke="var(--line)"
                  strokeDasharray="3 3"
                />
                <text x={pad.left - 10} y={y + 4} textAnchor="end" fill="var(--mute)" fontSize="11">
                  {formatTokens(tick)}
                </text>
              </g>
            );
          })}

          {/* Axis labels */}
          <text x={width / 2} y={height - 8} textAnchor="middle" fill="var(--mute)" fontSize="11">
            Blended Price / 1M tokens (log scale)
          </text>

          {/* Points */}
          {plotted.map(({ model, blended, context }) => {
            const cx = xPos(blended);
            const cy = yPos(context);
            const color = COMPANY_COLORS[model.companySlug] ?? "#141414";

            return (
              <g
                key={model.slug}
                className="cursor-pointer"
                onClick={() => onSelectModel(model.slug)}
                tabIndex={0}
                role="button"
                aria-label={`${model.name}: ${formatPrice(blended)} blended, ${formatTokens(context)} context`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectModel(model.slug);
                  }
                }}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={8}
                  fill={color}
                  fillOpacity={0.85}
                  stroke="var(--surface)"
                  strokeWidth={2}
                />
                <text x={cx + 11} y={cy + 4} fill="var(--ink)" fontSize="11" fontWeight="500">
                  {model.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {unplotted.length > 0 && (
        <div className="mt-4 text-xs text-[var(--mute)]">
          <span className="font-medium text-[var(--ink)]">Not plotted (price unpublished): </span>
          {unplotted.map((m, i) => (
            <span key={m.slug}>
              {i > 0 && " · "}
              <button
                type="button"
                onClick={() => onSelectModel(m.slug)}
                className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-[var(--ink)]"
              >
                <CompanyLogo slug={m.companySlug} size={12} />
                {m.name}
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
