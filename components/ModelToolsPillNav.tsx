"use client";

import Link from "next/link";
import { ModelToolIcon } from "@/components/ModelToolIcon";
import { CANONICAL_ROUTES, MODEL_TOOL_NAV_ITEMS } from "@/lib/navigation";

interface ModelToolsPillNavProps {
  /** Current pathname when rendered in SubpageHeader */
  pathname?: string;
  /** True when rendered in CheckModelsApp's Analytics header */
  isAnalyticsActive?: boolean;
  /** Optional SPA back handler (switches back to list view without full reload) */
  onBackToList?: () => void;
  /** Optional SPA handler to switch straight to Analytics without a server round-trip */
  onOpenAnalytics?: () => void;
  /** Optional chunk prefetch handler when hovering or focusing Analytics */
  onPrefetchAnalytics?: () => void;
  /** Override the leading back label (e.g. "Orbit" when rendered inside Model list) */
  backLabel?: string;
}

/**
 * Shared header pill bar matching Model list, Compare, Use cases, Benchmarks,
 * Glossary, and Analytics 1:1.
 * Mobile (<sm): single horizontal scrollable row so sticky headers stay compact.
 * Desktop/tablet (sm+): single centered pill row.
 */
export function ModelToolsPillNav({
  pathname = "",
  isAnalyticsActive = false,
  onBackToList,
  onOpenAnalytics,
  onPrefetchAnalytics,
  backLabel = CANONICAL_ROUTES.list.label,
}: ModelToolsPillNavProps) {
  const listCls =
    "inline-flex min-h-[38px] shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-[var(--mute)] transition-colors hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:min-h-[30px] sm:px-2 sm:py-0.5";

  return (
    <div className="order-last flex w-full basis-full justify-center md:order-none md:w-auto md:basis-auto md:justify-self-center">
      <nav
        aria-label="Primary navigation"
        className="flex w-fit max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full border border-[var(--line)] bg-[var(--surface)]/80 p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {onBackToList ? (
          <button
            type="button"
            onClick={onBackToList}
            aria-label={`Back to ${backLabel}`}
            className={listCls}
          >
            &larr; {backLabel}
          </button>
        ) : (
          <Link
            href={CANONICAL_ROUTES.list.href}
            aria-label={`Back to ${backLabel}`}
            className={listCls}
          >
            &larr; {backLabel}
          </Link>
        )}
        <span aria-hidden="true" className="h-3 w-px shrink-0 bg-[var(--line)]" />
        <div className="flex flex-nowrap items-center gap-0.5 text-[11px]">
          {MODEL_TOOL_NAV_ITEMS.map((item) => {
            const active =
              item.id === "analytics"
                ? isAnalyticsActive
                : !isAnalyticsActive && item.match(pathname);
            const cls = `inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:min-h-[30px] sm:px-2 sm:py-0.5 ${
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

            if (item.id === "analytics" && onOpenAnalytics) {
              return (
                <button
                  key={item.href}
                  type="button"
                  onClick={onOpenAnalytics}
                  onMouseEnter={onPrefetchAnalytics}
                  onFocus={onPrefetchAnalytics}
                  className={cls}
                >
                  <ModelToolIcon id={item.id} size={11} />
                  <span>{item.label}</span>
                </button>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onMouseEnter={item.id === "analytics" ? onPrefetchAnalytics : undefined}
                onFocus={item.id === "analytics" ? onPrefetchAnalytics : undefined}
                className={cls}
              >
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
