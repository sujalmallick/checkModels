"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GLOSSARY_HINTS } from "@/lib/glossary-hints";

interface TermHintProps {
  termId: string;
  label?: string;
}

interface TipCoords {
  top: number;
  left: number;
  width: number;
}

const VIEWPORT_PAD = 12;
const GAP = 8;

export function TermHint({ termId, label }: TermHintProps) {
  const entry = Object.hasOwn(GLOSSARY_HINTS, termId) ? GLOSSARY_HINTS[termId] : undefined;
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || pinned;
  const [coords, setCoords] = useState<TipCoords>({ top: -9999, left: -9999, width: 240 });
  const tipId = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => setHovered(false), 120);
  }, [clearCloseTimer]);

  const closeAll = useCallback(() => {
    clearCloseTimer();
    setHovered(false);
    setPinned(false);
  }, [clearCloseTimer]);

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(240, Math.max(180, vw - VIEWPORT_PAD * 2));
    const measuredHeight = tipRef.current?.offsetHeight || 110;

    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(VIEWPORT_PAD, Math.min(vw - width - VIEWPORT_PAD, left));

    let top = rect.top - measuredHeight - GAP;
    if (top < VIEWPORT_PAD) {
      top = Math.min(vh - measuredHeight - VIEWPORT_PAD, rect.bottom + GAP);
    }

    setCoords({ top, left, width });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        wrapRef.current &&
        !wrapRef.current.contains(target) &&
        !(tipRef.current && tipRef.current.contains(target))
      ) {
        closeAll();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeAll();
      }
    };
    const onReposition = () => updatePosition();
    document.addEventListener("pointerdown", onDocDown);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, closeAll, updatePosition]);

  if (!entry) return null;

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => {
        clearCloseTimer();
        setHovered(true);
      }}
      onMouseLeave={scheduleClose}
    >
      <button
        ref={btnRef}
        type="button"
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        aria-label={`Explain ${label ?? entry.term}`}
        onClick={(e) => {
          e.stopPropagation();
          clearCloseTimer();
          setPinned((prev) => !prev);
        }}
        className="touch-target-44 ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] font-serif text-[10px] italic text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
      >
        i
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <span
            ref={tipRef}
            id={tipId}
            role="tooltip"
            onMouseEnter={() => {
              clearCloseTimer();
              setHovered(true);
            }}
            onMouseLeave={scheduleClose}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className="z-[120] rounded-xl border border-[rgba(244,241,234,0.22)] bg-[#1b1b19] p-3 text-left text-xs font-normal normal-case tracking-normal text-[#f4f1ea] shadow-2xl"
          >
            <span className="block font-semibold text-[#f4f1ea]">{entry.term}</span>
            <span className="mt-1 block leading-relaxed text-[#d6d2c9]">{entry.short}</span>
            <Link
              href={`/glossary#${termId}`}
              onClick={closeAll}
              className="mt-2 inline-block text-[11px] font-medium text-[#f4f1ea] underline decoration-[rgba(244,241,234,0.35)] underline-offset-2 hover:decoration-[#f4f1ea]"
            >
              Examples in Glossary →
            </Link>
          </span>,
          document.body,
        )}
    </span>
  );
}
