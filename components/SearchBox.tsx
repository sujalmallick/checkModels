"use client";

import { memo, useEffect, useId, useRef, useState } from "react";
import type { ModelItem } from "@/lib/data/types";
import type { ParsedQuery } from "@/lib/query";
import { CompanyLogo } from "@/components/CompanyLogo";
import { formatTokenPricePair } from "@/lib/pricing";

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  parsedQuery: ParsedQuery;
  suggestions: ModelItem[];
  onSelectModel: (slug: string) => void;
  focusSignal?: number;
  onHiddenSlash?: () => void;
}

export const SearchBox = memo(function SearchBox({
  value,
  onChange,
  parsedQuery,
  suggestions,
  onSelectModel,
  focusSignal = 0,
  onHiddenSlash,
}: SearchBoxProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(
    () => () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (focusSignal > 0) {
      inputRef.current?.focus();
    }
  }, [focusSignal]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName;
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        tag !== "INPUT" &&
        tag !== "TEXTAREA" &&
        tag !== "SELECT" &&
        !activeEl?.isContentEditable
      ) {
        const el = inputRef.current;
        if (!el) return;
        if (el.getClientRects().length > 0) {
          e.preventDefault();
          el.focus();
        } else if (onHiddenSlash) {
          e.preventDefault();
          onHiddenSlash();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onHiddenSlash]);

  const visibleSuggestions = value.trim().length > 0 ? suggestions.slice(0, 6) : [];
  const isListboxOpen = open && value.trim().length > 0;
  const activeOptionId =
    isListboxOpen && visibleSuggestions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (!open || visibleSuggestions.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleSuggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + visibleSuggestions.length) % visibleSuggestions.length);
    } else if (e.key === "Enter") {
      const chosen = visibleSuggestions[activeIndex];
      if (chosen) {
        e.preventDefault();
        onSelectModel(chosen.slug);
        setOpen(false);
      }
    }
  };

  return (
    <div className="relative mx-auto w-full max-w-[360px]">
      <div
        onClick={(e) => {
          if ((e.target as HTMLElement).tagName !== "BUTTON") {
            inputRef.current?.focus();
          }
        }}
        className="flex min-h-[44px] cursor-text items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)]/90 px-3.5 py-2 shadow-xs transition-colors focus-within:border-[var(--ink)]"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="shrink-0 text-[var(--mute)]"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={isListboxOpen}
          aria-controls={isListboxOpen ? listboxId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onFocus={() => {
            if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
            setOpen(true);
          }}
          onBlur={() => {
            if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
            blurTimerRef.current = setTimeout(() => setOpen(false), 150);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Try open weights under $4"
          aria-label="Search AI models"
          className="w-full bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--mute)] focus:outline-none"
        />
        {value ? (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear search"
            className="touch-target-44 relative z-10 text-xs text-[var(--mute)] hover:text-[var(--ink)]"
          >
            Clear
          </button>
        ) : (
          <kbd className="hidden rounded border border-[var(--line)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--mute)] sm:inline-block">
            /
          </kbd>
        )}
      </div>

      {parsedQuery.activeDescriptions.length > 0 && (
        <p className="mt-1.5 px-2 text-xs text-[var(--mute)]">
          Filters: {parsedQuery.activeDescriptions.join(" · ")}
          {parsedQuery.textTerms ? ` · “${parsedQuery.textTerms}”` : ""}
        </p>
      )}

      {isListboxOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Search suggestions"
          className="absolute right-0 left-0 z-40 mt-2 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-lg"
        >
          {visibleSuggestions.length === 0 ? (
            <p className="px-4 py-3 text-xs text-[var(--mute)]">No models match “{value}”.</p>
          ) : (
            visibleSuggestions.map((model, idx) => (
              <button
                key={model.slug}
                id={`${listboxId}-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelectModel(model.slug);
                  setOpen(false);
                }}
                onClick={() => {
                  onSelectModel(model.slug);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                  idx === activeIndex ? "bg-[var(--paper)]" : "hover:bg-[var(--paper)]/60"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <CompanyLogo slug={model.companySlug} size={16} />
                  <span className="truncate font-medium">{model.name}</span>
                  <span className="truncate text-xs text-[var(--mute)]">{model.companyName}</span>
                </span>
                <span className="shrink-0 font-mono text-xs text-[var(--mute)]">
                  {formatTokenPricePair(model.inputPerMtok, model.outputPerMtok)}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
});
