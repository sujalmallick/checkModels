"use client";

import { useCopyToClipboard } from "@/lib/hooks/useCopyToClipboard";

interface CopyApiIdButtonProps {
  apiId: string | null;
  compact?: boolean;
}

export function CopyApiIdButton({ apiId, compact = false }: CopyApiIdButtonProps) {
  const { copied, copy } = useCopyToClipboard(1500);

  if (!apiId) {
    return <span className="font-mono text-xs text-[var(--mute)]">—</span>;
  }

  const handleCopy = () => {
    void copy(apiId);
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleCopy}
        title={`Copy API ID: ${apiId}`}
        aria-label={copied ? `Copied ${apiId}` : `Copy API ID ${apiId}`}
        className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-transparent px-1 -ml-1 py-0.5 font-mono text-xs text-[var(--mute)] transition-colors hover:border-[var(--line)] hover:bg-[var(--surface)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
      >
        <span className="truncate">{copied ? "Copied ✓" : apiId}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Click to copy API ID"
      className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 font-mono text-xs transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
    >
      <span>{copied ? "Copied API ID ✓" : apiId}</span>
    </button>
  );
}
