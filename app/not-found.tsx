import Link from "next/link";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";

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
            href="/"
            className="rounded-full bg-[var(--ink)] px-5 py-2.5 text-[var(--paper)] transition-opacity hover:opacity-90"
          >
            Back to 3D Orbit &rarr;
          </Link>
          <Link
            href="/?view=explore"
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            Explore Chart
          </Link>
          <Link
            href="/?view=list"
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            Model list
          </Link>
          <Link
            href="/compare"
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
          >
            Compare Models
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
