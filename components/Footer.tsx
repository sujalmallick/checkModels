"use client";

import Link from "next/link";
import type { CompanyItem, CompanySlug } from "@/lib/data/types";
import { Logo } from "@/components/Logo";

interface FooterProps {
  companies: CompanyItem[];
  modelsCount: number;
  lastUpdatedLabel: string;
  onSelectView: (view: "orbit" | "list" | "explore") => void;
  onSelectCompany: (slug: CompanySlug) => void;
}

export function Footer({
  companies,
  modelsCount,
  lastUpdatedLabel,
  onSelectView,
  onSelectCompany,
}: FooterProps) {
  return (
    <footer className="border-t border-[var(--line)] bg-[var(--paper)]">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
          {/* Brand & Promise */}
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => {
                onSelectView("orbit");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
            >
              <Logo />
            </button>
            <p className="max-w-sm text-sm text-[var(--mute)]">
              Fast, minimal AI model directory. Every price and benchmark cites a primary source and
              date—unpublished values stay <span className="font-mono">—</span>.
            </p>
            <p className="text-xs text-[var(--mute)]">
              {modelsCount} models · {companies.length} labs · {lastUpdatedLabel}
            </p>
          </div>

          {/* Views & Shortcuts */}
          <div className="space-y-2.5 text-sm">
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">Views</p>
            <ul className="space-y-1.5">
              {(
                [
                  { id: "orbit", label: "3D Model Orbit" },
                  { id: "list", label: "Company Table" },
                  { id: "explore", label: "Price vs. Context" },
                ] as const
              ).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectView(item.id);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
              <li>
                <Link
                  href="/benchmarks"
                  className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                >
                  Benchmarks guide
                </Link>
              </li>
              <li>
                <Link
                  href="/use/coding-agents"
                  className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                >
                  Coding agents
                </Link>
              </li>
              <li>
                <Link
                  href="/use/run-it-yourself"
                  className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                >
                  Open-weights models
                </Link>
              </li>
              <li>
                <a
                  href="/api/v1/models"
                  className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                >
                  Public JSON API
                </a>
              </li>
              <li>
                <Link
                  href="/compare"
                  className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                >
                  Compare models
                </Link>
              </li>
              <li>
                <Link
                  href="/changelog"
                  className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                >
                  Changelog
                </Link>
              </li>
              <li>
                <a
                  href="/rss.xml"
                  className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                >
                  RSS feed
                </a>
              </li>
            </ul>
          </div>

          {/* Labs quick jump */}
          <div className="space-y-2.5 text-sm">
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
              Labs indexed
            </p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
              {companies.map((c) => (
                <li key={c.slug}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCompany(c.slug);
                      onSelectView("list");
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                  >
                    {c.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5 text-xs text-[var(--mute)]">
          <span>
            checkModels · Read-first architecture · No status pills · Zero tracking ·{" "}
            <a
              href="https://artificialanalysis.ai/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
            >
              Source: Artificial Analysis (artificialanalysis.ai)
            </a>
          </span>
          <span className="font-mono">/ search · C compare · Esc close</span>
        </div>
      </div>
    </footer>
  );
}
