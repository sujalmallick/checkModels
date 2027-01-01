"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { ModelItem } from "@/lib/data/types";
import { CompanyLogo } from "@/components/CompanyLogo";

const OrbitView = dynamic(() => import("@/views/orbit/OrbitView").then((m) => m.OrbitView), {
  ssr: false,
});

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotionSnapshot() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getReducedMotionServerSnapshot() {
  return false;
}

interface OrbitStageProps {
  models: ModelItem[];
  onSelectModel: (slug: string) => void;
  onSwitchToList: () => void;
  onShuffle?: () => void;
  mobilePrototype?: "a" | "b";
  benchmarkCoverage?: { scored: number; total: number };
}

/**
 * Keeps the SSR-rendered hero <h1> mounted permanently for fast LCP & 0 CLS,
 * while dynamically loading the 3D Orbit cards & physics after first paint / idle.
 */
export function OrbitStage({
  models,
  onSelectModel,
  onSwitchToList,
  onShuffle,
  mobilePrototype,
  benchmarkCoverage,
}: OrbitStageProps) {
  const [orbitReady, setOrbitReady] = useState(false);
  const [miniIndex, setMiniIndex] = useState(0);
  const [shuffleSignal, setShuffleSignal] = useState(0);
  const [layoutMode, setLayoutMode] = useState<"orbit" | "grid">("orbit");
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );

  useEffect(() => {
    if (models.length === 0 || reducedMotion) return;
    const id = setInterval(() => {
      setMiniIndex((prev) => (prev + 1) % models.length);
    }, 2600);
    return () => clearInterval(id);
  }, [models.length, reducedMotion]);

  useEffect(() => {
    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      const id = window.requestIdleCallback(() => setOrbitReady(true), { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(() => setOrbitReady(true), 400);
    return () => clearTimeout(timer);
  }, []);

  const miniModel = models[miniIndex % Math.max(models.length, 1)];

  return (
    <div className="relative h-[calc(100dvh-var(--header-h,56px))] min-h-[240px] w-full overflow-hidden pb-[env(safe-area-inset-bottom)] select-none sm:h-[calc(100dvh-76px)]">
      {/* Center headline layered above cards (z-30) */}
      <div
        data-stage-hero="true"
        className={`pointer-events-none absolute inset-x-0 z-30 mx-auto max-w-[288px] px-4 text-center transition-all duration-500 sm:max-w-2xl sm:px-6 ${
          layoutMode === "grid"
            ? "top-2 origin-top translate-y-0 scale-[0.58] py-1 sm:top-3 sm:scale-[0.64]"
            : mobilePrototype === "a" || mobilePrototype === "b"
              ? "top-[48%] -translate-y-1/2 max-[479px]:portrait:top-2.5 max-[479px]:portrait:translate-y-0 sm:top-1/2"
              : "top-[48%] -translate-y-1/2 sm:top-1/2"
        }`}
      >
        <h1 className="font-display text-[26px] font-medium leading-[1.02] tracking-[-0.045em] sm:text-[clamp(30px,4vw,56px)]">
          One Map for
          <br />
          Every{" "}
          {miniModel && (
            <button
              type="button"
              onClick={() => setShuffleSignal((prev) => prev + 1)}
              title="Click to shuffle model orbit"
              aria-label={`Shuffle model orbit (${miniModel.companyName})`}
              className="pointer-events-auto relative mx-1 inline-flex items-center justify-center align-middle text-[var(--ink)] transition-transform hover:scale-110 sm:h-[0.78em] sm:w-[0.64em] sm:-rotate-9 sm:rounded-[5px] sm:border sm:border-[var(--line)] sm:bg-[var(--mini-bg)] sm:text-[var(--mini-ink)] sm:shadow-sm"
              style={
                {
                  "--mini-bg": miniModel.cardBg,
                  "--mini-ink": miniModel.cardInk,
                } as React.CSSProperties
              }
            >
              <CompanyLogo slug={miniModel.companySlug} size={18} />
            </button>
          )}{" "}
          AI Model.
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-xs text-[var(--mute)] sm:text-sm">
          Compare models across pricing, context, and verified benchmarks.
        </p>
        {benchmarkCoverage && benchmarkCoverage.total > 0 && (
          <p className="mx-auto mt-2 inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--surface)]/80 px-2.5 py-0.5 font-mono text-[10px] text-[var(--mute)] sm:text-[11px]">
            Benchmarks for {benchmarkCoverage.scored} of {benchmarkCoverage.total} models
          </p>
        )}
        <div className="pointer-events-auto mt-4 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onSwitchToList}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--ink)] px-5 text-xs font-medium text-[var(--paper)] transition-transform hover:scale-[1.02] sm:text-sm"
          >
            <span>Explore</span>
            <span aria-hidden="true">&rarr;</span>
          </button>
          <Link
            href="/compare"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--line)] bg-[var(--surface)]/90 px-5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] sm:text-sm"
          >
            Compare
          </Link>
        </div>
      </div>

      {orbitReady && (
        <OrbitView
          models={models}
          onSelectModel={onSelectModel}
          onSwitchToList={onSwitchToList}
          onShuffle={onShuffle}
          mobilePrototype={mobilePrototype}
          showHero={false}
          shuffleSignal={shuffleSignal}
          onLayoutModeChange={setLayoutMode}
        />
      )}
    </div>
  );
}
