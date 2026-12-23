"use client";

import { useRef } from "react";
import type { CompanyItem, CompanySlug } from "@/lib/data/types";
import { CompanyLogo } from "@/components/CompanyLogo";

export type CompanyTabSlug = CompanySlug | "all";

interface CompanyTabsProps {
  companies: CompanyItem[];
  activeSlug: CompanyTabSlug;
  onSelect: (slug: CompanyTabSlug) => void;
}

export function CompanyTabs({ companies, activeSlug, onSelect }: CompanyTabsProps) {
  const listRef = useRef<HTMLDivElement>(null);

  const tabs: Array<{ slug: CompanyTabSlug; name: string; isAll: boolean }> = [
    { slug: "all", name: "All labs", isAll: true },
    ...companies.map((company) => ({ slug: company.slug, name: company.name, isAll: false })),
  ];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    if (e.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (e.key === "Home") nextIndex = 0;
    if (e.key === "End") nextIndex = tabs.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      const target = tabs[nextIndex];
      if (target) {
        onSelect(target.slug);
        const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        buttons?.[nextIndex]?.focus();
      }
    }
  };

  return (
    <div className="sticky top-[var(--header-h,112px)] z-20 -mx-3 border-b border-[var(--line)] bg-[var(--paper)]/85 px-3 pt-2 backdrop-blur-xl sm:top-[var(--header-h,69px)] sm:-mx-6 sm:px-6">
      <div
        ref={listRef}
        role="tablist"
        aria-label="AI model companies"
        className="-my-1 flex items-center gap-1 overflow-x-auto py-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab, index) => {
          const selected = tab.slug === activeSlug;
          return (
            <button
              key={tab.slug}
              role="tab"
              type="button"
              id={`tab-${tab.slug}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelect(tab.slug)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={`touch-target-44 inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 border-b-2 px-3 py-2 text-sm leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                selected
                  ? "border-[var(--ink)] font-semibold text-[var(--ink)]"
                  : "border-transparent text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              {tab.isAll ? (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  width={15}
                  height={15}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  className="shrink-0"
                >
                  <rect x="2" y="2" width="4.5" height="4.5" rx="1" />
                  <rect x="9.5" y="2" width="4.5" height="4.5" rx="1" />
                  <rect x="2" y="9.5" width="4.5" height="4.5" rx="1" />
                  <rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1" />
                </svg>
              ) : (
                <CompanyLogo slug={tab.slug} size={15} />
              )}
              <span>{tab.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
