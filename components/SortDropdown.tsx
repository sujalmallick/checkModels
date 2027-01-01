"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ListSortMode } from "@/lib/list-export";

interface SortOption {
  value: ListSortMode;
  label: string;
}

const SORT_OPTIONS: readonly SortOption[] = [
  { value: "default", label: "Default" },
  { value: "cheapest", label: "Cheapest (blended 3:1)" },
  { value: "fastest", label: "Fastest" },
  { value: "context", label: "Largest context" },
  { value: "newest", label: "Newest" },
];

interface SortDropdownProps {
  value: ListSortMode;
  onChange: (value: ListSortMode) => void;
  hideFastest?: boolean;
}

export function SortDropdown({ value, onChange, hideFastest = false }: SortDropdownProps) {
  const options = hideFastest
    ? SORT_OPTIONS.filter((opt) => opt.value !== "fastest")
    : SORT_OPTIONS;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      options.findIndex((opt) => opt.value === value),
    ),
  );
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const current = options.find((opt) => opt.value === value) ?? options[0]!;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleSelect = (next: ListSortMode) => {
    onChange(next);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setActiveIndex(
          Math.max(
            0,
            options.findIndex((opt) => opt.value === value),
          ),
        );
        setOpen(true);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const option = options[activeIndex];
      if (option) handleSelect(option.value);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        ref={buttonRef}
        type="button"
        aria-label="Sort models"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          setActiveIndex(
            Math.max(
              0,
              options.findIndex((opt) => opt.value === value),
            ),
          );
          setOpen((prev) => !prev);
        }}
        onKeyDown={handleKeyDown}
        className="inline-flex h-9 min-h-[36px] items-center justify-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-xs font-medium leading-none text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
      >
        <span>{current.label}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          className={`h-3.5 w-3.5 shrink-0 text-[var(--mute)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        >
          <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Sort order"
          aria-activedescendant={`${listId}-opt-${options[activeIndex]?.value ?? "default"}`}
          className="absolute left-0 top-full z-40 mt-1.5 min-w-[196px] rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1 shadow-2xl"
        >
          {options.map((opt, idx) => {
            const selected = opt.value === value;
            const highlighted = idx === activeIndex;
            return (
              <li
                key={opt.value}
                id={`${listId}-opt-${opt.value}`}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => handleSelect(opt.value)}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs transition-colors ${
                  selected
                    ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : highlighted
                      ? "bg-[var(--paper)] text-[var(--ink)]"
                      : "text-[var(--ink)]/90 hover:bg-[var(--paper)] hover:text-[var(--ink)]"
                }`}
              >
                <span>{opt.label}</span>
                {selected && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="h-3.5 w-3.5 shrink-0"
                  >
                    <path
                      d="M3.5 8.5 6.5 11.5 12.5 4.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
