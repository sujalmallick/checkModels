"use client";

import type { UsePickerPreset } from "@/lib/data/types";

interface UsePickerProps {
  presets: UsePickerPreset[];
  activeQuery: string;
  onSelect: (query: string) => void;
}

export function UsePicker({ presets, activeQuery, onSelect }: UsePickerProps) {
  return (
    <section
      aria-label="Start here picker"
      className="flex max-w-full flex-wrap items-center gap-x-2.5 gap-y-2 rounded-xl border border-[var(--line)]/70 bg-[var(--surface)]/35 px-3 py-2"
    >
      <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
        Start here
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((preset) => {
          const isActive = activeQuery.trim().toLowerCase() === preset.query.toLowerCase();
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelect(isActive ? "" : preset.query)}
              title={preset.description}
              className={`touch-target-44 inline-flex items-center rounded-md border px-2.5 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                isActive
                  ? "border-solid border-[var(--ink)] bg-[var(--surface)] font-medium text-[var(--ink)]"
                  : "border-dashed border-[var(--line)] bg-transparent text-[var(--mute)] hover:border-solid hover:border-[var(--ink)]/60 hover:bg-[var(--surface)] hover:text-[var(--ink)]"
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
