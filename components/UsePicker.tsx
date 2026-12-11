"use client";

import type { UsePickerPreset } from "@/lib/data/types";

interface UsePickerProps {
  presets: UsePickerPreset[];
  activeQuery: string;
  onSelect: (query: string) => void;
}

export function UsePicker({ presets, activeQuery, onSelect }: UsePickerProps) {
  return (
    <section aria-label="Start here picker" className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <span className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
        Start here
      </span>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {presets.map((preset) => {
          const isActive = activeQuery.trim().toLowerCase() === preset.query.toLowerCase();
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelect(isActive ? "" : preset.query)}
              title={preset.description}
              className={`border-b pb-0.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)] ${
                isActive
                  ? "border-[var(--ink)] font-semibold text-[var(--ink)]"
                  : "border-transparent text-[var(--mute)] hover:border-[var(--line)] hover:text-[var(--ink)]"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
