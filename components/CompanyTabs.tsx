"use client";

import { useRef } from "react";
import type { CompanyItem, CompanySlug } from "@/lib/data/types";
import { CompanyLogo } from "@/components/CompanyLogo";

interface CompanyTabsProps {
  companies: CompanyItem[];
  activeSlug: CompanySlug;
  onSelect: (slug: CompanySlug) => void;
}

export function CompanyTabs({ companies, activeSlug, onSelect }: CompanyTabsProps) {
  const listRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % companies.length;
    if (e.key === "ArrowLeft") nextIndex = (index - 1 + companies.length) % companies.length;
    if (e.key === "Home") nextIndex = 0;
    if (e.key === "End") nextIndex = companies.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      const target = companies[nextIndex];
      if (target) {
        onSelect(target.slug);
        const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        buttons?.[nextIndex]?.focus();
      }
    }
  };

  return (
    <div className="sticky top-[var(--header-h,112px)] z-20 -mx-3 border-b border-[var(--line)] bg-[var(--paper)]/95 px-3 pt-2 backdrop-blur-sm sm:top-[var(--header-h,69px)] sm:-mx-6 sm:px-6">
      <div
        ref={listRef}
        role="tablist"
        aria-label="AI model companies"
        className="-my-1 flex items-center gap-1 overflow-x-auto py-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {companies.map((company, index) => {
          const selected = company.slug === activeSlug;
          return (
            <button
              key={company.slug}
              role="tab"
              type="button"
              id={`tab-${company.slug}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelect(company.slug)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={`touch-target-44 inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                selected
                  ? "border-[var(--ink)] font-semibold text-[var(--ink)]"
                  : "border-transparent text-[var(--mute)] hover:text-[var(--ink)]"
              }`}
            >
              <CompanyLogo slug={company.slug} size={15} />
              <span>{company.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
