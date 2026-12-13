"use client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--paper)] text-[var(--ink)] antialiased">
        <main className="mx-auto flex min-h-screen max-w-xl flex-col items-start justify-center px-6 py-16">
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--mute)]">
            Temporary issue
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">
            Something went wrong loading checkModels.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--mute)]">
            Please try again in a moment. If the problem continues, check back shortly.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-6 inline-flex h-10 items-center rounded-full bg-[var(--ink)] px-5 text-sm font-medium text-[var(--paper)]"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
