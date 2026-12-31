"use client";

import Link from "next/link";
import { CANONICAL_ROUTES } from "@/lib/navigation";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-start justify-center px-6 py-16">
      <p className="font-mono text-xs uppercase tracking-wider text-[var(--mute)]">
        Temporary issue
      </p>
      <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[var(--ink)]">
        We couldn&apos;t load the model directory right now.
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-[var(--mute)]">
        Something went wrong while loading this page. Your request was safe, and you can try again
        in a moment.
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-xs text-[var(--mute)]">Reference: {error.digest}</p>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex h-10 items-center rounded-full bg-[var(--ink)] px-5 text-sm font-medium text-[var(--paper)]"
        >
          Try again
        </button>
        <Link
          href={CANONICAL_ROUTES.orbit.href}
          className="inline-flex h-10 items-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-medium text-[var(--ink)]"
        >
          Back to home
        </Link>
      </div>
    </main>
  );
}
