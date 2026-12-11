import Link from "next/link";
import { Logo } from "@/components/Logo";

export function SubpageHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--paper)]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink)]"
        >
          <Logo />
        </Link>
        <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-5 text-sm">
          <Link href="/" className="text-[var(--mute)] hover:text-[var(--ink)]">
            Orbit
          </Link>
          <Link href="/?view=list" className="text-[var(--mute)] hover:text-[var(--ink)]">
            Directory
          </Link>
          <Link href="/?view=explore" className="text-[var(--mute)] hover:text-[var(--ink)]">
            Explore
          </Link>
          <Link href="/benchmarks" className="text-[var(--mute)] hover:text-[var(--ink)]">
            Benchmarks
          </Link>
          <Link href="/compare" className="text-[var(--mute)] hover:text-[var(--ink)]">
            Compare
          </Link>
          <Link href="/changelog" className="text-[var(--mute)] hover:text-[var(--ink)]">
            Changelog
          </Link>
        </nav>
      </div>
    </header>
  );
}
