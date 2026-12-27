import type { Metadata } from "next";
import Link from "next/link";
import { getChangelogItems } from "@/lib/changelog";
import { buildBreadcrumbJsonLd, buildSubpageMetadata } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";

export const revalidate = 300;

export const metadata: Metadata = buildSubpageMetadata({
  title: "Changelog — Launches, Price Changes & Deprecations | checkModels",
  description:
    "Chronological log of AI model releases, API price changes, and deprecations tracked by checkModels.",
  path: "/changelog",
  alternatesTypes: {
    "application/rss+xml": "/rss.xml",
  },
});

export default async function ChangelogPage() {
  const items = await getChangelogItems();
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Changelog", path: "/changelog" },
  ]);

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbLd) }}
      />
      <SubpageHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-8">
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
              Updates
            </p>
            <h1 className="font-display text-4xl font-semibold tracking-tight">Changelog</h1>
            <p className="max-w-xl text-sm text-[var(--mute)]">
              Model releases, API price changes, and deprecation notices. Every approved price edit
              records the percentage delta automatically.
            </p>
          </div>
          <a
            href="/rss.xml"
            className="touch-target-44 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-1.5 text-xs font-medium hover:border-[var(--ink)]"
          >
            RSS feed ↗
          </a>
        </header>

        {items.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-6 py-10 text-center text-sm text-[var(--mute)]">
            No changelog entries have been published yet.
          </div>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {items.map((item) => {
              const pct = item.priceChangePct;
              const hasPct = pct !== undefined && pct !== null && pct !== 0;
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-1.5 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[var(--mute)]">
                        {item.happenedAt}
                      </span>
                      <span className="rounded border border-[var(--line)] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[var(--mute)]">
                        {item.kind}
                      </span>
                      {hasPct && (
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                            pct < 0
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                              : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                          }`}
                        >
                          {pct > 0 ? `+${pct}%` : `${pct}%`}
                        </span>
                      )}
                      {item.kind === "deprecation" && (
                        <span className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-rose-300">
                          {item.deprecationDate ? `Sunset ${item.deprecationDate}` : "Deprecated"}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-[var(--ink)]">{item.summary}</p>
                  </div>
                  <Link
                    href={`/m/${item.modelSlug}`}
                    className="touch-target-44 shrink-0 text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
                  >
                    {item.modelName} &rarr;
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
      <Footer />
    </div>
  );
}
