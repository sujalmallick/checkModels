import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";

interface AdminAuthLayoutProps {
  children: ReactNode;
}

/**
 * Centered dark-theme shell for the /admin authorization page.
 */
export function AdminAuthLayout({ children }: AdminAuthLayoutProps) {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[var(--paper)] px-4 py-12 text-[var(--ink)]">
      {/* Subtle ambient glow matching dark surface palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,rgba(244,241,234,0.06),transparent_65%)]"
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--surface)]/95 p-6 shadow-2xl sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="transition-opacity hover:opacity-80">
            <Logo />
          </Link>
          <span className="rounded-full border border-[var(--line)] bg-[var(--paper)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--mute)]">
            Admin
          </span>
        </div>

        <div className="mt-6">{children}</div>
      </div>

      <div className="relative z-10 mt-6 text-center">
        <Link
          href="/"
          className="text-xs text-[var(--mute)] transition-colors hover:text-[var(--ink)]"
        >
          &larr; Back to checkModels
        </Link>
      </div>
    </main>
  );
}
