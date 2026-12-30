"use client";

import type { RefObject } from "react";
import { CompanyLogo } from "@/components/CompanyLogo";
import type { ChartPoint } from "@/lib/data/explore-fixture";
import { formatPrice, formatTokens } from "@/lib/pricing";

interface ExplorePeekCardProps {
  cardRef: RefObject<HTMLDivElement | null>;
  point: ChartPoint | null;
  isPinned: boolean;
  isTouchHint: boolean;
}

export function ExplorePeekCard({ cardRef, point, isPinned, isTouchHint }: ExplorePeekCardProps) {
  const versionLabel =
    point?.intelligenceIndexVersion &&
    point.intelligenceIndexVersion.trim() !== "" &&
    point.intelligenceIndexVersion.trim() !== "—"
      ? point.intelligenceIndexVersion.trim()
      : null;

  return (
    <>
      {/* Screen reader polite announcement */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {point
          ? `${point.name} by ${point.companyName}. Blended price ${formatPrice(point.blendedPerMtok)} per million tokens. ${
              point.intelligenceIndex !== null
                ? `${point.intelligenceIndexName}${versionLabel ? ` ${versionLabel}` : ""}: ${point.intelligenceIndex}.`
                : "No intelligence score."
            } ${point.openWeights ? "Open weights." : "Closed weights."}`
          : ""}
      </div>

      {/* Edge-aware floating peek card positioned via ref + rAF */}
      <div
        ref={cardRef}
        role="region"
        aria-label={point ? `${point.name} preview` : "Model preview"}
        data-testid="explore-peek-card"
        style={{
          opacity: point ? 1 : 0,
          pointerEvents: "none",
          transform: "translate3d(-9999px, -9999px, 0)",
        }}
        className="absolute left-0 top-0 z-20 w-[min(290px,calc(100vw-24px))] rounded-xl border border-[var(--line)] bg-[var(--paper)]/95 p-3.5 text-xs shadow-[0_14px_34px_rgba(20,20,20,0.14)] backdrop-blur-md transition-opacity duration-100"
      >
        {point && (
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)]">
                  <CompanyLogo slug={point.companySlug} className="h-4 w-4" />
                </span>
                <div>
                  <p className="font-display text-sm font-semibold leading-tight text-[var(--ink)]">
                    {point.name}
                  </p>
                  <p className="text-[11px] text-[var(--mute)]">{point.companyName}</p>
                </div>
              </div>
              <span className="text-[11px] text-[var(--mute)]">
                {point.openWeights ? "Open weights" : "Closed weights"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-y border-[var(--line)] py-2 font-mono text-[11px]">
              <div>
                <span className="block font-sans text-[10px] text-[var(--mute)]">In / Out</span>
                <span className="text-[var(--ink)]">
                  {formatPrice(point.inputPerMtok)} / {formatPrice(point.outputPerMtok)}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-[var(--mute)]">Blended</span>
                <span className="font-semibold text-[var(--ink)]">
                  {formatPrice(point.blendedPerMtok)}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-[var(--mute)]">
                  {point.intelligenceIndexName}
                  {versionLabel ? ` (${versionLabel})` : ""}
                </span>
                <span className="font-semibold text-[var(--ink)]">
                  {point.intelligenceIndex !== null ? point.intelligenceIndex : "—"}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-[var(--mute)]">
                  Context · Speed
                </span>
                <span className="text-[var(--ink)]">
                  {formatTokens(point.contextTokens)} ·{" "}
                  {point.speedTokensPerSec !== null ? `${point.speedTokensPerSec} t/s` : "—"}
                </span>
              </div>
            </div>

            <p className="line-clamp-2 text-[11px] leading-snug text-[var(--ink)]">
              {point.bestFor}
            </p>

            <div className="flex items-center justify-between text-[10px] text-[var(--mute)]">
              <span>
                Released {point.releasedAt} · Data {point.measuredAt}
              </span>
              <span className="font-medium text-[var(--ink)]">
                {isPinned
                  ? "In compare"
                  : isTouchHint
                    ? "Tap again to compare"
                    : "Click to compare"}
              </span>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
