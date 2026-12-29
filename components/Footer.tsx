"use client";

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { GITHUB_REPO_URL } from "@/lib/github/stars";
import {
  FOOTER_RESOURCE_LINKS,
  FOOTER_VIEW_LINKS,
  USE_CASE_NAV_LINKS,
  type AppViewMode,
} from "@/lib/navigation";

interface FooterProps {
  onSelectView?: (view: AppViewMode) => void;
}

function scrollToTop() {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
}

export function Footer({ onSelectView }: FooterProps) {
  return (
    <footer className="border-t border-[var(--line)] bg-[var(--paper)]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-8 md:flex-row md:items-start">
          {/* Brand & Source Attribution */}
          <div className="max-w-sm space-y-2.5">
            {onSelectView ? (
              <button
                type="button"
                onClick={() => {
                  onSelectView("orbit");
                  scrollToTop();
                }}
                className="text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
              >
                <Logo />
              </button>
            ) : (
              <Link
                href="/"
                className="inline-block text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
              >
                <Logo />
              </Link>
            )}
            <p className="text-sm text-[var(--mute)]">
              Minimal AI model directory with source-linked pricing and benchmarks.
            </p>
            <p className="text-xs leading-relaxed text-[var(--mute)]">
              Pricing:{" "}
              <a
                href="https://openrouter.ai/models"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
              >
                OpenRouter
              </a>{" "}
              and primary provider pages. Benchmarks:{" "}
              <a
                href="https://livebench.ai/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
              >
                LiveBench
              </a>
              ,{" "}
              <a
                href="https://artificialanalysis.ai/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
              >
                Artificial Analysis
              </a>
              , and lab-reported release posts.
            </p>
            <p className="text-xs text-[var(--mute)]">
              Made by Sujal Mallick (
              <a
                href="https://github.com/sujalmallick"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
              >
                @sujalmallick
              </a>
              )
            </p>
          </div>

          {/* Modular Canonical Link Groups */}
          <div className="grid grid-cols-2 gap-8 text-sm sm:grid-cols-3 sm:gap-12">
            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                Views
              </p>
              <ul className="space-y-1.5">
                {FOOTER_VIEW_LINKS.map((item) => (
                  <li key={item.href}>
                    {onSelectView && item.view ? (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectView(item.view!);
                          scrollToTop();
                        }}
                        className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                      >
                        {item.label}
                      </button>
                    ) : (
                      <Link
                        href={item.href}
                        className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                      >
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                Use cases
              </p>
              <ul className="space-y-1.5">
                {USE_CASE_NAV_LINKS.map((item) => (
                  <li key={item.slug}>
                    <Link
                      href={item.href}
                      className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                Resources
              </p>
              <ul className="space-y-1.5">
                {FOOTER_RESOURCE_LINKS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                  >
                    GitHub
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
