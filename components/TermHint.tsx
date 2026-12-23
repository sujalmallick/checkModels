"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { GLOSSARY_BY_ID } from "@/lib/glossary";

interface TermHintProps {
  termId: string;
  label?: string;
}

export function TermHint({ termId, label }: TermHintProps) {
  const entry = GLOSSARY_BY_ID.get(termId);
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDocDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!entry) return null;

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        aria-label={`Explain ${label ?? entry.term}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="touch-target-44 ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] font-serif text-[10px] italic text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
      >
        i
      </button>
      {open && (
        <span
          id={tipId}
          role="tooltip"
          className="absolute bottom-full left-1/2 z-50 mb-1.5 w-56 -translate-x-1/2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-2.5 text-left text-[11px] font-normal normal-case tracking-normal text-[var(--ink)] shadow-lg"
        >
          <span className="block font-medium text-[var(--ink)]">{entry.term}</span>
          <span className="mt-0.5 block leading-snug text-[var(--mute)]">{entry.short}</span>
          <Link
            href={`/glossary#${entry.id}`}
            className="mt-1.5 inline-block text-[10px] font-medium text-[var(--ink)] underline decoration-[var(--line)] underline-offset-2 hover:decoration-[var(--ink)]"
          >
            Examples in Glossary &rarr;
          </Link>
        </span>
      )}
    </span>
  );
}
