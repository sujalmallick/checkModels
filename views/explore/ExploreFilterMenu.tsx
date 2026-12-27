"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

interface ExploreFilterMenuProps {
  label: string;
  activeCount?: number;
  align?: "left" | "right";
  widthClass?: string;
  children: (close: () => void) => ReactNode;
}

export function ExploreFilterMenu({
  label,
  activeCount = 0,
  align = "left",
  widthClass = "w-64",
  children,
}: ExploreFilterMenuProps) {
  const [open, setOpen] = useState(false);
  const [flipRight, setFlipRight] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const checkViewportFit = () => {
      if (align === "right") {
        setFlipRight(true);
        return;
      }
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      setFlipRight(rect.left + 260 > window.innerWidth - 12);
    };
    checkViewportFit();
    const onDocDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocDown);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", checkViewportFit);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", checkViewportFit);
    };
  }, [open, align]);

  const isActive = activeCount > 0;
  const resolvedRight = align === "right" || flipRight;

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
          isActive || open
            ? "border-[var(--ink)] bg-[var(--ink)]/10 text-[var(--ink)]"
            : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink)]"
        }`}
      >
        <span>{label}</span>
        {isActive && (
          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--ink)] px-1 font-mono text-[10px] font-semibold text-[var(--paper)]">
            {activeCount}
          </span>
        )}
        <svg
          aria-hidden="true"
          viewBox="0 0 12 12"
          className={`h-3 w-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M2.5 4.5 6 8l3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={`absolute top-full z-[95] mt-1.5 max-h-[70vh] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border border-[rgba(244,241,234,0.2)] bg-[#1b1b19] p-3 text-xs text-[#f4f1ea] shadow-2xl ${widthClass} ${
            resolvedRight ? "right-0" : "left-0"
          }`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
