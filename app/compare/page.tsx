import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getModels } from "@/lib/data/repository";
import { slimModelsForClient } from "@/lib/model-display";
import { buildBreadcrumbJsonLd, buildSubpageMetadata } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { ComparePageClient } from "@/components/ComparePageClient";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";

export const revalidate = 300;

export const metadata: Metadata = buildSubpageMetadata({
  title: "Compare AI Models Side by Side | checkModels",
  description:
    "Compare up to three AI models side by side across pricing, 3:1 blended cost, context window, modalities, and open-weights access.",
  path: "/compare",
});

export default async function ComparePage() {
  const models = await getModels();
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Compare", path: "/compare" },
  ]);
  const noJsFallback = (
    <div className="sr-only">
      <h1>Compare AI Models Side by Side</h1>
      <ul>
        {models.map((m) => (
          <li key={m.slug}>
            <Link href={`/m/${m.slug}`}>
              {m.name} ({m.companyName})
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbLd) }}
      />
      <SubpageHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <noscript>
          <div className="mb-6 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 text-sm text-[var(--ink)]">
            <h1 className="font-display text-lg font-semibold">Compare AI Models Side by Side</h1>
            <p className="mt-1 text-[var(--mute)]">
              Interactive side-by-side selection requires JavaScript. You can open any model page
              directly below.
            </p>
          </div>
        </noscript>
        <Suspense
          fallback={
            <div>
              <p className="text-sm text-[var(--mute)]">Loading comparison…</p>
              {noJsFallback}
            </div>
          }
        >
          <ComparePageClient models={slimModelsForClient(models)} />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
