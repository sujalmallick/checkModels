"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import { estimateLocalMemory } from "@/lib/hardware-fit";
import { useCopyToClipboard } from "@/lib/hooks/useCopyToClipboard";
import {
  computeBlendedPrice,
  formatPrice,
  formatTokenPricePair,
  formatTokens,
} from "@/lib/pricing";
import { formatAccessLabel, getSafeExternalUrl, isOpenRouterSourceUrl } from "@/lib/model-display";
import { CompanyLogo } from "@/components/CompanyLogo";

interface ModelDetailDrawerProps {
  model: ModelItem | null;
  isCompared: boolean;
  canAddCompare: boolean;
  onClose: () => void;
  onToggleCompare: (slug: string) => void;
}

export function ModelDetailDrawer({
  model,
  isCompared,
  canAddCompare,
  onClose,
  onToggleCompare,
}: ModelDetailDrawerProps) {
  const { copied, copy } = useCopyToClipboard(1500);
  const dialogRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const isOpen = Boolean(model);

  useEffect(() => {
    if (!isOpen) return;
    const previousActive = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (closeBtnRef.current) {
      closeBtnRef.current.focus();
    } else {
      dialogRef.current?.focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusables.length === 0) {
          e.preventDefault();
          dialogRef.current.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey) {
          if (
            document.activeElement === first ||
            !dialogRef.current.contains(document.activeElement)
          ) {
            e.preventDefault();
            last.focus();
          }
        } else if (
          document.activeElement === last ||
          !dialogRef.current.contains(document.activeElement)
        ) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (
        previousActive &&
        typeof previousActive.focus === "function" &&
        document.contains(previousActive)
      ) {
        previousActive.focus();
      }
    };
  }, [isOpen]);

  if (!model) return null;

  const blended = computeBlendedPrice(model.inputPerMtok, model.outputPerMtok);
  const memoryTiers = model.openWeights ? estimateLocalMemory(model.parameterCountB) : null;
  const q4Tier = memoryTiers?.find((tier) => tier.id === "q4") ?? null;
  const safePriceSourceUrl = getSafeExternalUrl(model.priceSourceUrl);
  const safeProviderDocsUrl = getSafeExternalUrl(model.providerDocsUrl);

  const handleCopyApi = () => {
    if (!model.apiId) return;
    void copy(model.apiId);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-black/30 backdrop-blur-[2px] sm:items-stretch"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${model.name} details`}
    >
      <aside
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] w-full overflow-y-auto rounded-t-3xl border-t border-[var(--line)] bg-[var(--surface)] p-6 shadow-2xl focus:outline-none sm:max-h-none sm:max-w-[420px] sm:rounded-none sm:border-t-0 sm:border-l sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5 text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            <CompanyLogo slug={model.companySlug} size={18} />
            <span>
              {model.companyName} · {model.tier}
            </span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close detail drawer"
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--line)] text-sm hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
          >
            ✕
          </button>
        </div>

        <h2 className="font-display mt-4 text-3xl font-semibold tracking-tight">{model.name}</h2>
        <p className="mt-2 text-sm text-[var(--mute)]">{model.description}</p>

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <Link
            href={`/m/${model.slug}`}
            className="inline-flex min-h-[40px] items-center rounded-full bg-[var(--ink)] px-4 py-2 text-xs font-medium text-[var(--paper)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
          >
            Open full page &rarr;
          </Link>

          <button
            type="button"
            disabled={!isCompared && !canAddCompare}
            onClick={() => onToggleCompare(model.slug)}
            className={`min-h-[40px] rounded-full border px-4 py-2 text-xs font-medium transition-colors ${
              isCompared
                ? "border-[var(--ink)] bg-[var(--paper)] text-[var(--ink)]"
                : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-40"
            }`}
          >
            {isCompared ? "On compare tray ✓" : "Add to compare"}
          </button>

          {model.apiId && (
            <button
              type="button"
              onClick={handleCopyApi}
              title={`Copy API ID: ${model.apiId}`}
              className="min-h-[40px] max-w-full truncate rounded-full border border-[var(--line)] px-3.5 py-2 font-mono text-xs hover:border-[var(--ink)]"
            >
              {copied ? "Copied API ID ✓" : model.apiId}
            </button>
          )}
        </div>

        {/* Key specs grid */}
        <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-3 border-y border-[var(--line)] py-4 text-sm">
          <div>
            <dt className="text-xs text-[var(--mute)]">Input / Output (1M)</dt>
            <dd className="mt-0.5 font-mono tabular-nums">
              {formatTokenPricePair(model.inputPerMtok, model.outputPerMtok)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--mute)]">Blended (3:1)</dt>
            <dd className="mt-0.5 font-mono tabular-nums">{formatPrice(blended)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--mute)]">Context window</dt>
            <dd className="mt-0.5 font-mono tabular-nums">{formatTokens(model.contextTokens)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--mute)]">Max output</dt>
            <dd className="mt-0.5 font-mono tabular-nums">{formatTokens(model.maxOutputTokens)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--mute)]">Access</dt>
            <dd className="mt-0.5">
              {formatAccessLabel(model.openWeights, model.license, "Closed")}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--mute)]">Input types</dt>
            <dd className="mt-0.5 capitalize">{model.modalitiesIn.join(", ")}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--mute)]">Parameters</dt>
            <dd className="mt-0.5 font-mono">
              {model.parameterCountB !== null ? `${model.parameterCountB}B` : "Not published"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--mute)]">Released</dt>
            <dd className="mt-0.5 font-mono">{model.releasedAt || "—"}</dd>
          </div>
        </dl>

        {model.openWeights && (
          <div className="mt-4 border-b border-[var(--line)] pb-4 text-xs">
            <p className="font-medium text-[var(--ink)]">Can I run it locally?</p>
            <p className="mt-1 text-[var(--mute)]">
              {q4Tier !== null
                ? `Rough 4-bit estimate: ~${q4Tier.gb} GB unified/VRAM (${q4Tier.fit}; weights + ~2 GB overhead).`
                : "Parameter count not published; cannot estimate memory."}
            </p>
          </div>
        )}

        <p className="mt-4 text-xs text-[var(--mute)]">
          Full API snippets, cost calculator, price history, and benchmarks are on the{" "}
          <Link
            href={`/m/${model.slug}`}
            className="font-medium text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
          >
            full model page
          </Link>
          .
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-4 text-xs text-[var(--mute)]">
          <span>
            {model.priceSourcePublisher === "OpenRouter" ||
            isOpenRouterSourceUrl(model.priceSourceUrl)
              ? `OpenRouter routed price (${model.priceCheckedAt ?? "date unknown"})`
              : model.priceCheckedAt
                ? `Pricing checked ${model.priceCheckedAt}`
                : "Pricing not verified"}
          </span>
          <div className="flex gap-4">
            {safePriceSourceUrl && (
              <a
                href={safePriceSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-[var(--ink)]"
              >
                Pricing source ↗
              </a>
            )}
            {safeProviderDocsUrl && (
              <a
                href={safeProviderDocsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-[var(--ink)]"
              >
                Provider docs ↗
              </a>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
