"use client";

import Link from "next/link";
import { ModelToolIcon } from "@/components/ModelToolIcon";
import { MODEL_TOOL_NAV_ITEMS } from "@/lib/navigation";

interface ModelToolsPillNavProps {
  /** Current pathname when rendered in SubpageHeader */
  pathname?: string;
  /** True when rendered in CheckModelsApp's Analytics header */
  isAnalyticsActive?: boolean;
  /** Optional SPA back handler (switches back to list view without full reload) */
  onBackToList?: () => void;
}

/**
 * Shared header pill bar matching Model Picker, Benchmarks, Glossary, and Analytics 1:1.
 * Mobile: compact ← Back link + 2×2 icon grid. Desktop/tablet: single horizontal pill row.
 */
export function ModelToolsPillNav({
  pathname = "",
  isAnalyticsActive = false,
  onBackToList,
}: ModelToolsPillNavProps) {
  const backCls =
    "touch-target-44 inline-flex shrink-0 items-center self-start whitespace-nowrap rounded-full px-2 py-1 text-[11px] text-[var(--mute)] transition-colors hover:text-[var(--ink)] sm:self-auto sm:px-2 sm:py-0.5 sm:text-[11px]";

  return (
    <div className="order-last flex w-full basis-full justify-center md:order-none md:w-auto md:basis-auto md:justify-self-center">
      <nav
        aria-label="Primary navigation"
        className="flex w-full flex-col gap-1.5 sm:w-fit sm:max-w-full sm:flex-row sm:flex-nowrap sm:items-center sm:gap-0.5 sm:rounded-full sm:border sm:border-[var(--line)] sm:bg-[var(--surface)]/80 sm:p-0.5"
      >
        {onBackToList ? (
          <button
            type="button"
            onClick={onBackToList}
            aria-label="Back to all models"
            className={backCls}
          >
            &larr; Back
          </button>
        ) : (
          <Link href="/?view=list&company=all" aria-label="Back to all models" className={backCls}>
            &larr; Back
          </Link>
        )}
        <span aria-hidden="true" className="hidden h-3 w-px shrink-0 bg-[var(--line)] sm:block" />
        <div className="grid w-full grid-cols-2 gap-1 rounded-2xl border border-[var(--line)] bg-[var(--surface)]/80 p-1 text-xs sm:flex sm:w-auto sm:flex-nowrap sm:items-center sm:gap-0.5 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:text-[11px]">
          {MODEL_TOOL_NAV_ITEMS.map((item) => {
            const active =
              item.id === "analytics"
                ? isAnalyticsActive
                : !isAnalyticsActive && item.match(pathname);
            const cls = `touch-target-44 inline-flex min-h-[34px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:min-h-0 sm:gap-1 sm:rounded-full sm:px-2 sm:py-0.5 ${
              active
                ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                : "text-[var(--mute)] hover:bg-[var(--paper)] hover:text-[var(--ink)] sm:hover:bg-transparent"
            }`;

            if (item.id === "analytics" && isAnalyticsActive) {
              return (
                <span key={item.href} aria-current="page" className={cls}>
                  <ModelToolIcon id={item.id} size={11} />
                  <span>{item.label}</span>
                </span>
              );
            }

            return (
              <Link key={item.href} href={item.href} className={cls}>
                <ModelToolIcon id={item.id} size={11} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
