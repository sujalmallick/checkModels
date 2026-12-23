"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ModelItem } from "@/lib/data/types";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";
import { CompanyLogo } from "@/components/CompanyLogo";

interface CompareModalProps {
  open: boolean;
  models: ModelItem[];
  onClose: () => void;
  onRemove: (slug: string) => void;
}

export function CompareModal({ open, models, onClose, onRemove }: CompareModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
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
        e.preventDefault();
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
  }, [open]);

  if (!open) return null;

  const compareHref =
    models.length > 0
      ? `/compare?models=${models.map((m) => encodeURIComponent(m.slug)).join(",")}`
      : "/compare";

  const handleCopyLink = () => {
    void navigator.clipboard?.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Compare AI models"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-2xl focus:outline-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              Compare models ({models.length}/3)
            </h2>
            <p className="text-xs text-[var(--mute)]">Side-by-side comparison synced in the URL.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={compareHref}
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center rounded-full bg-[var(--ink)] px-3.5 py-2 text-xs font-medium text-[var(--paper)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            >
              Open full compare &rarr;
            </Link>
            <button
              type="button"
              onClick={handleCopyLink}
              className="touch-target-44 inline-flex min-h-[44px] items-center rounded-full border border-[var(--line)] px-3.5 py-1.5 text-xs font-medium hover:border-[var(--ink)]"
            >
              {copiedLink ? "Link copied ✓" : "Copy link"}
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close comparison"
              className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--line)] text-sm hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            >
              ✕
            </button>
          </div>
        </div>

        {models.length === 0 ? (
          <p className="py-10 text-center text-sm text-[var(--mute)]">
            Select up to 3 models to compare them side by side.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line)]">
                  <th className="py-2.5 pr-4 text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                    Metric
                  </th>
                  {models.map((m) => (
                    <th key={m.slug} className="min-w-[170px] py-2.5 pr-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-display font-semibold">
                          <CompanyLogo slug={m.companySlug} size={15} />
                          {m.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRemove(m.slug)}
                          aria-label={`Remove ${m.name}`}
                          className="touch-target-44 text-xs text-[var(--mute)] hover:text-[var(--ink)]"
                        >
                          ✕
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                <tr>
                  <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Company</td>
                  {models.map((m) => (
                    <td key={m.slug} className="py-2.5 pr-4">
                      {m.companyName}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Input / Output (1M)</td>
                  {models.map((m) => (
                    <td key={m.slug} className="py-2.5 pr-4 font-mono">
                      {formatPrice(m.inputPerMtok)} / {formatPrice(m.outputPerMtok)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Blended (3:1)</td>
                  {models.map((m) => (
                    <td key={m.slug} className="py-2.5 pr-4 font-mono">
                      {formatPrice(computeBlendedPrice(m.inputPerMtok, m.outputPerMtok))}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Context</td>
                  {models.map((m) => (
                    <td key={m.slug} className="py-2.5 pr-4 font-mono">
                      {formatTokens(m.contextTokens)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Max output</td>
                  {models.map((m) => (
                    <td key={m.slug} className="py-2.5 pr-4 font-mono">
                      {formatTokens(m.maxOutputTokens)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Access</td>
                  {models.map((m) => (
                    <td key={m.slug} className="py-2.5 pr-4">
                      {m.openWeights ? `Open weights (${m.license ?? "Unknown"})` : "API only"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Modalities (In)</td>
                  {models.map((m) => (
                    <td key={m.slug} className="py-2.5 pr-4 capitalize">
                      {m.modalitiesIn.join(", ")}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-xs text-[var(--mute)]">Best for</td>
                  {models.map((m) => (
                    <td key={m.slug} className="py-2.5 pr-4 text-xs text-[var(--mute)]">
                      {m.bestFor}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
