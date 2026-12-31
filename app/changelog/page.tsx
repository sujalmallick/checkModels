import type { Metadata } from "next";
import { getChangelogData } from "@/lib/changelog";
import { buildBreadcrumbJsonLd, buildSubpageMetadata } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";
import { ChangelogList } from "./ChangelogList";

export const revalidate = 3600;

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
  const { items, source } = await getChangelogData();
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
              Model releases, API price changes, and deprecation notices. Percentage deltas show the
              blended (3:1 input:output) change when both before and after prices are recorded.
            </p>
          </div>
          <a
            href="/rss.xml"
            className="touch-target-44 inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-1.5 text-xs font-medium hover:border-[var(--ink)]"
          >
            RSS feed ↗
          </a>
        </header>

        {source === "fallback" && (
          <div
            role="status"
            data-testid="changelog-fallback-banner"
            className="mt-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
          >
            Showing static catalog snapshot because live changelog history is currently unavailable
            or empty.
          </div>
        )}

        <ChangelogList items={items} />
      </main>
      <Footer />
    </div>
  );
}
