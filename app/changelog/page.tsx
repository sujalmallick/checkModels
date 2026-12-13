import type { Metadata } from "next";
import Link from "next/link";
import { getStaticChangelogItems } from "@/lib/changelog";
import { buildBreadcrumbJsonLd } from "@/lib/seo";
import { SubpageHeader } from "@/components/SubpageHeader";

export const metadata: Metadata = {
  title: "Changelog — Launches, Price Changes & Deprecations | checkModels",
  description:
    "Chronological log of AI model releases, API price changes, and deprecations tracked by checkModels.",
  alternates: {
    canonical: "/changelog",
    types: {
      "application/rss+xml": "/rss.xml",
    },
  },
};

export default function ChangelogPage() {
  const items = getStaticChangelogItems();
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Changelog", path: "/changelog" },
  ]);

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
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
              Model releases, API price changes, and deprecations. Every price edit creates an entry
              automatically.
            </p>
          </div>
          <a
            href="/rss.xml"
            className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-1.5 text-xs font-medium hover:border-[var(--ink)]"
          >
            RSS feed ↗
          </a>
        </header>

        <ul className="divide-y divide-[var(--line)]">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-1.5 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
            >
              <div className="space-y-1">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-xs text-[var(--mute)]">{item.happenedAt}</span>
                  <span className="text-xs uppercase tracking-wider text-[var(--mute)]">
                    {item.kind}
                  </span>
                </div>
                <p className="text-sm text-[var(--ink)]">{item.summary}</p>
              </div>
              <Link
                href={`/m/${item.modelSlug}`}
                className="shrink-0 text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
              >
                {item.modelName} →
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
