"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--paper,#121211)] text-[var(--ink,#f4f1ea)] antialiased">
        <main className="mx-auto flex min-h-screen max-w-xl flex-col items-start justify-center px-6 py-16">
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--mute,#9b968d)]">
            Temporary issue
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">
            Something went wrong loading checkModels.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--mute,#9b968d)]">
            Please try again in a moment. If the problem continues, check back shortly.
          </p>
          {error.digest && (
            <p className="mt-2 font-mono text-xs text-[var(--mute,#9b968d)]">
              Reference: {error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={() => reset()}
            className="mt-6 inline-flex h-10 items-center rounded-full bg-[var(--ink,#f4f1ea)] px-5 text-sm font-medium text-[var(--paper,#121211)]"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
