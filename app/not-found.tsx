import Link from "next/link";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";
import { CANONICAL_ROUTES } from "@/lib/navigation";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--paper)] text-[var(--ink)]">
      <SubpageHeader />

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-20 text-center sm:px-6">
        <p className="font-mono text-xs uppercase tracking-widest text-[var(--mute)]">
          404 · Not Found
        </p>

        <h1 className="font-display mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          This page isn&rsquo;t on the map.
        </h1>

        <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--mute)]">
          The model slug, lab, or route you requested doesn&rsquo;t exist or may have moved.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3 text-xs font-medium">
          <Link
            href={CANONICAL_ROUTES.orbit.href}
            className="rounded-full bg-[var(--ink)] px-5 py-2.5 text-[var(--paper)] transition-opacity hover:opacity-90"
          >
            Back to {CANONICAL_ROUTES.orbit.label} &rarr;
          </Link>
          <Link
            href={CANONICAL_ROUTES.analytics.href}
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            {CANONICAL_ROUTES.analytics.label}
          </Link>
          <Link
            href={CANONICAL_ROUTES.list.href}
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            {CANONICAL_ROUTES.list.label}
          </Link>
          <Link
            href={CANONICAL_ROUTES.compare.href}
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            {CANONICAL_ROUTES.compare.label}
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
