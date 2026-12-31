import { Suspense } from "react";
import type { Metadata } from "next";
import { MAX_COMPARE_MODELS } from "@/lib/compare-matrix";
import { getModels } from "@/lib/data/repository";
import { slimModelsForClient } from "@/lib/model-display";
import { buildBreadcrumbJsonLd, buildSubpageMetadata } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { ComparePageClient } from "@/components/ComparePageClient";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";

export const revalidate = 3600;

export const metadata: Metadata = buildSubpageMetadata({
  title: "Compare AI Models Side by Side | checkModels",
  description:
    "Compare up to four AI models side by side across pricing, 3:1 blended cost, context window, modalities, and open-weights access.",
  path: "/compare",
});

export default async function ComparePage() {
  const models = await getModels();

  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Compare", path: "/compare" },
  ]);

  const ssrFallback = (
    <div className="space-y-4">
      <div className="border-b border-[var(--line)] pb-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          Compare models (0/{MAX_COMPARE_MODELS})
        </h1>
        <p className="mt-1 text-sm text-[var(--mute)]">
          Pick up to {MAX_COMPARE_MODELS} AI models side by side.
        </p>
      </div>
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
            <h2 className="font-display text-lg font-semibold">Compare AI Models Side by Side</h2>
            <p className="mt-1 text-[var(--mute)]">
              Interactive side-by-side selection requires JavaScript. You can open any model page
              directly below.
            </p>
          </div>
        </noscript>
        <Suspense fallback={ssrFallback}>
          <ComparePageClient models={slimModelsForClient(models)} />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
