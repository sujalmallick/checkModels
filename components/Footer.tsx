"use client";

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { GITHUB_REPO_URL } from "@/lib/github/stars";

interface FooterProps {
  onSelectView?: (view: "orbit" | "list" | "explore") => void;
}

const EXPLORE_VIEWS = [
  { id: "orbit", label: "3D Orbit" },
  { id: "list", label: "Model list" },
  { id: "explore", label: "Price vs. Context" },
] as const;

const RESOURCE_LINKS = [
  { href: "/benchmarks", label: "Benchmarks" },
  { href: "/compare", label: "Compare" },
  { href: "/changelog", label: "Changelog" },
  { href: "/glossary", label: "Glossary" },
] as const;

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
                  window.scrollTo({ top: 0, behavior: "smooth" });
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
              Fast, minimal AI model directory. Every price and benchmark cites a primary source and
              date—unpublished values stay <span className="font-mono">—</span>.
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
              ) ·{" "}
              <a
                href="https://artificialanalysis.ai/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
              >
                Source: Artificial Analysis (artificialanalysis.ai)
              </a>
            </p>
          </div>

          {/* Compact Modular Link Groups */}
          <div className="grid grid-cols-2 gap-10 text-sm sm:gap-14">
            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                Views
              </p>
              <ul className="space-y-1.5">
                {EXPLORE_VIEWS.map((item) => (
                  <li key={item.id}>
                    {onSelectView ? (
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
                    ) : (
                      <Link
                        href={item.id === "orbit" ? "/" : `/?view=${item.id}`}
                        className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                      >
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
                <li>
                  <Link
                    href="/use/coding-agents"
                    className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                  >
                    Use cases
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                Resources
              </p>
              <ul className="space-y-1.5">
                {RESOURCE_LINKS.map((item) => (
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
                    href="/api/v1/models"
                    className="text-[var(--ink)]/85 underline-offset-4 hover:text-[var(--ink)] hover:underline"
                  >
                    JSON API
                  </a>
                </li>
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
