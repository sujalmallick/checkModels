"use client";

interface NerdToggleProps {
  enabled: boolean;
  onToggle: () => void;
}

export function NerdToggle({ enabled, onToggle }: NerdToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      onClick={onToggle}
      className="touch-target-44 inline-flex items-center gap-2 border-b border-[var(--line)] pb-0.5 text-xs font-medium text-[var(--mute)] transition-colors hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
    >
      <span
        className={`inline-block h-2 w-2 rounded-full ${
          enabled ? "bg-[var(--ink)]" : "border border-[var(--mute)]"
        }`}
        aria-hidden="true"
      />
      <span>Benchmark details {enabled ? "on" : "off"}</span>
    </button>
  );
}
