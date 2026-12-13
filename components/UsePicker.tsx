"use client";

import type { UsePickerPreset } from "@/lib/data/types";

interface UsePickerProps {
  presets: UsePickerPreset[];
  activeQuery: string;
  onSelect: (query: string) => void;
}

export function UsePicker({ presets, activeQuery, onSelect }: UsePickerProps) {
  return (
    <section aria-label="Start here picker" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
        Start here
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {presets.map((preset) => {
          const isActive = activeQuery.trim().toLowerCase() === preset.query.toLowerCase();
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelect(isActive ? "" : preset.query)}
              title={preset.description}
              className={`touch-target-44 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                isActive
                  ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]"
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
