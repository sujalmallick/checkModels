import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { buildBreadcrumbJsonLd, buildSubpageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildSubpageMetadata({
  title: "Privacy Policy | checkModels",
  description:
    "How checkModels handles server logs, rate limiting, analytics, cookies, and future advertising disclosures.",
  path: "/privacy",
});

export default function PrivacyPage() {
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Privacy", path: "/privacy" },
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
            Privacy Policy
          </h1>
          <p className="text-xs text-[var(--mute)]">Last updated: December 30, 2026</p>
        </header>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            1. Overview &amp; Data Minimization
          </h2>
          <p className="text-[var(--mute)]">
            checkModels is a public AI model directory. You do not need an account, email address,
            or login to browse models, compare pricing, or query the public JSON API. We do not sell
            personal information.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            2. Server Logs &amp; Abuse Protection
          </h2>
          <p className="text-[var(--mute)]">
            When you visit the site or call{" "}
            <code className="text-[var(--ink)]">/api/v1/models</code>, our hosting and rate-limiting
            infrastructure transiently processes request metadata (such as your IP address, user
            agent, and requested path) to prevent abuse, enforce rate limits (60 requests/minute on
            public endpoints), and diagnose errors.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            3. Cookies &amp; Analytics
          </h2>
          <ul className="list-disc space-y-2 pl-5 text-[var(--mute)]">
            <li>
              <strong className="text-[var(--ink)]">Public browsing:</strong> We use privacy-focused
              aggregate web analytics (Vercel Web Analytics) when deployed on Vercel to measure page
              performance without cross-site tracking.
            </li>
            <li>
              <strong className="text-[var(--ink)]">Admin routes only:</strong> Strictly necessary{" "}
              <code className="text-[var(--ink)]">HttpOnly</code> session and OAuth state cookies
              are set only if an administrator signs in at{" "}
              <code className="text-[var(--ink)]">/admin</code>.
            </li>
          </ul>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            4. Advertising &amp; Third-Party Services
          </h2>
          <p className="text-[var(--mute)]">
            checkModels may display advertisements in the future to support hosting and data sync
            costs. If third-party ad partners are enabled, they may use cookies or device
            identifiers in accordance with their own privacy policies and applicable consent laws
            (such as GDPR/CCPA). Where required, a consent prompt will be shown before personalized
            ad cookies are loaded.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[var(--ink)]/90">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
            5. External Links &amp; Contact
          </h2>
          <p className="text-[var(--mute)]">
            Pages include outbound links to primary AI labs, OpenRouter, LiveBench, and GitHub.
            Those external sites have their own privacy practices. For privacy questions or removal
            requests, open an issue on the{" "}
            <a
              href="https://github.com/sujalmallick/checkModels"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--ink)] underline underline-offset-4"
            >
              checkModels GitHub repository
            </a>
            . See also our{" "}
            <Link href="/terms" className="text-[var(--ink)] underline underline-offset-4">
              Terms of Use
            </Link>
            .
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
