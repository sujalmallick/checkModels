"use client";

import { useEffect, useRef, useState } from "react";

interface CopyApiIdButtonProps {
  apiId: string | null;
}

export function CopyApiIdButton({ apiId }: CopyApiIdButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!apiId) {
    return <span className="font-mono text-sm text-[var(--mute)]">—</span>;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(apiId);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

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
