"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { GITHUB_REPO_URL } from "@/lib/github/stars";
import { Logo } from "@/components/Logo";

const NAV_ITEMS = [
  {
    href: "/benchmarks",
    label: "Benchmarks",
    match: (p: string) => p.startsWith("/benchmarks"),
  },
  {
    href: "/compare",
    label: "Compare",
    match: (p: string) => p.startsWith("/compare"),
  },
  {
    href: "/changelog",
    label: "Changelog",
    match: (p: string) => p.startsWith("/changelog"),
  },
];

export function SubpageHeader() {
  const pathname = usePathname();
  const router = useRouter();

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--paper)]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
        <Link
          href="/"
          className="touch-target-44 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
        >
          <Logo />
        </Link>

        <nav
          aria-label="Primary navigation"
          className="order-last flex w-full flex-nowrap items-center justify-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface)]/80 p-1 text-[11px] sm:order-none sm:w-auto sm:justify-start sm:text-xs"
        >
          <button
            type="button"
            onClick={handleBack}
            className="touch-target-44 shrink-0 rounded-full px-2.5 py-1 text-[var(--mute)] transition-colors hover:text-[var(--ink)] sm:px-3"
          >
            &larr; Back
          </button>
          <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-[var(--line)]" />
          {NAV_ITEMS.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`touch-target-44 shrink-0 rounded-full px-2.5 py-1 transition-colors sm:px-3 ${
                  active
                    ? "bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "text-[var(--mute)] hover:text-[var(--ink)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <a
          href={GITHUB_REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="View checkModels on GitHub"
          className="touch-target-44 inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5 fill-current">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
          <span>GitHub</span>
        </a>
      </div>
    </header>
  );
}
