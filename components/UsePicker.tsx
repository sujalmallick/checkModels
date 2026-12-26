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
      className="flex w-full max-w-full flex-col gap-2 rounded-2xl border border-[var(--line)]/70 bg-[var(--surface)]/35 p-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2.5 sm:rounded-xl sm:px-3 sm:py-2"
    >
      <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
        Start here
      </span>
      <div className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
        {presets.map((preset) => {
          const isActive = activeQuery.trim().toLowerCase() === preset.query.toLowerCase();
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelect(isActive ? "" : preset.query)}
              title={preset.description}
              className={`touch-target-44 inline-flex min-h-[36px] items-center justify-center rounded-lg border px-2.5 py-1.5 text-center text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] sm:min-h-0 sm:rounded-md sm:py-1 ${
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
