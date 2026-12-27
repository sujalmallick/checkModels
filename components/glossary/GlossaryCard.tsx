"use client";

import { useEffect, useRef, useState } from "react";
import { GLOSSARY_BY_ID, getGlossaryCategoryLabel, type GlossaryTerm } from "@/lib/glossary";

interface GlossaryCardProps {
  item: GlossaryTerm;
  showCategory?: boolean;
  compact?: boolean;
  onJumpToTerm?: (termId: string) => void;
}

export function GlossaryCard({
  item,
  showCategory = false,
  compact = false,
  onJumpToTerm,
}: GlossaryCardProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/glossary#${item.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked on insecure origins or permission denial
      setCopied(false);
    }
  };

  const relatedEntries = (item.related ?? [])
    .map((id) => GLOSSARY_BY_ID.get(id))
    .filter((entry): entry is GlossaryTerm => Boolean(entry));

  if (compact) {
    return (
      <article
        id={item.id}
        className="group scroll-mt-36 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 transition-colors hover:border-[var(--ink)]/30 target:border-[var(--ink)] target:ring-1 target:ring-[var(--ink)]/30 sm:scroll-mt-24"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-2">
            <h3 className="font-display text-sm font-semibold text-[var(--ink)]">{item.term}</h3>
            {showCategory && (
              <span className="text-[10px] uppercase tracking-wider text-[var(--mute)]">
                {getGlossaryCategoryLabel(item.category)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleCopyLink}
            aria-label={copied ? `Copied link to ${item.term}` : `Copy link to ${item.term}`}
            className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] text-[var(--mute)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
          >
            {copied ? "Copied" : "#"}
          </button>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[var(--mute)]">{item.short}</p>
      </article>
    );
  }

  return (
    <article
      id={item.id}
      className="group flex scroll-mt-36 flex-col rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 transition-colors hover:border-[var(--ink)]/25 target:border-[var(--ink)] target:ring-1 target:ring-[var(--ink)]/30 sm:scroll-mt-24"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {showCategory && (
            <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[var(--mute)]">
              {getGlossaryCategoryLabel(item.category)}
            </p>
          )}
          <h3 className="font-display text-base font-semibold text-[var(--ink)]">{item.term}</h3>
        </div>
        <button
          type="button"
          onClick={handleCopyLink}
          aria-label={copied ? `Copied link to ${item.term}` : `Copy link to ${item.term}`}
          title={copied ? "Link copied" : "Copy link to term"}
          className="shrink-0 rounded-lg border border-transparent px-2 py-1 font-mono text-[11px] text-[var(--mute)] transition-colors hover:border-[var(--line)] hover:bg-[var(--paper)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
        >
          {copied ? "Copied" : "#"}
        </button>
      </div>

      <p className="mt-1.5 text-sm font-medium text-[var(--ink)]/95">{item.short}</p>
      <p className="mt-1.5 pb-3.5 text-xs leading-relaxed text-[var(--mute)]">{item.detail}</p>

      <div className="mt-auto space-y-2.5 border-t border-dashed border-[var(--line)] pt-2.5">
        <p className="text-xs leading-relaxed text-[var(--ink)]/90">
          <span className="font-medium text-[var(--mute)]">Example: </span>
          {item.example}
        </p>
        {relatedEntries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[var(--mute)]">See also:</span>
            {relatedEntries.map((rel) => (
              <a
                key={rel.id}
                href={`#${rel.id}`}
                onClick={() => onJumpToTerm?.(rel.id)}
                className="rounded-md border border-[var(--line)] bg-[var(--paper)]/70 px-2 py-0.5 text-[var(--mute)] transition-colors hover:border-[var(--ink)]/40 hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
              >
                {rel.term}
              </a>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
