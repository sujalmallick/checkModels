import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { buildBreadcrumbJsonLd, buildSubpageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildSubpageMetadata({
  title: "Terms of Use | checkModels",
  description:
    "Terms of Use for checkModels, public API fair-use limits, data attribution, and source-code licensing.",
  path: "/terms",
});

export default function TermsPage() {
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Terms", path: "/terms" },
  ]);

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbLd) }}
      />
      <SubpageHeader />
      <main className="mx-auto max-w-4xl space-y-8 px-4 py-10 sm:px-6">
        <header className="space-y-2.5 border-b border-[var(--line)] pb-6">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">Legal</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Terms of Use
          </h1>
          <p className="text-xs text-[var(--mute)]">Last updated: December 30, 2026</p>
        </header>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            1. Informational Purpose &amp; No Warranty
          </h2>
          <p className="text-[var(--mute)]">
            checkModels provides AI model pricing, context limits, and benchmark summaries for
            informational and comparison purposes only. While every figure includes its source and
            check date, providers change pricing and specifications frequently. Always verify
            current pricing and limits directly with the model provider before making production or
            financial commitments. The service is provided &ldquo;as is&rdquo; without warranties
            of any kind.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            2. Public API &amp; Dataset Fair Use
          </h2>
          <ul className="list-disc space-y-2 pl-5 text-[var(--mute)]">
            <li>
              <strong className="text-[var(--ink)]">Permitted use:</strong> You may access the site
              and query <code className="text-[var(--ink)]">/api/v1/models</code> or{" "}
              <code className="text-[var(--ink)]">/data/models.json</code> for personal, research,
              educational, and internal evaluation purposes within published rate limits (60
              requests/minute per IP).
            </li>
            <li>
              <strong className="text-[var(--ink)]">Prohibited use:</strong> You may not perform
              automated bulk scraping designed to bypass rate limits, resell or commercially
              republish the compiled checkModels dataset as a competing directory, or attempt to
              probe or disrupt admin/sync endpoints.
            </li>
          </ul>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            3. Source Code License
          </h2>
          <p className="text-[var(--mute)]">
            The checkModels source code is made available under the{" "}
            <strong className="text-[var(--ink)]">PolyForm Noncommercial License 1.0.0</strong> (see{" "}
            <code className="text-[var(--ink)]">LICENSE</code> in the repository). Commercial use,
            commercial hosting, or commercial redistribution of the codebase by third parties is not
            permitted without prior written permission from the owner (Sujal Mallick).
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            4. Upstream Sources &amp; Trademarks
          </h2>
          <p className="text-[var(--mute)]">
            Pricing metadata is sourced from primary provider documentation and{" "}
            <a
              href="https://openrouter.ai/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--ink)] underline underline-offset-4"
            >
              OpenRouter
            </a>
            . Independent benchmark snapshots are sourced from{" "}
            <a
              href="https://livebench.ai/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--ink)] underline underline-offset-4"
            >
              LiveBench
            </a>{" "}
            (licensed under CC BY 4.0). All company names, model names, and logos belong to their
            respective owners and are used solely for identification. See also our{" "}
            <Link href="/privacy" className="text-[var(--ink)] underline underline-offset-4">
              Privacy Policy
            </Link>
            .
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
