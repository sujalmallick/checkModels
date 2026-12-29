import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { MAX_COMPARE_MODELS } from "@/lib/compare-matrix";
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
    "Compare up to four AI models side by side across pricing, 3:1 blended cost, context window, modalities, and open-weights access.",
  path: "/compare",
});

interface ComparePageProps {
  searchParams?: Promise<{ models?: string | string[]; compare?: string | string[] }>;
}

function parseInitialSlugs(
  rawParam: string | string[] | undefined,
  validSlugs: Set<string>,
): string[] {
  const raw = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => validSlugs.has(s)),
    ),
  ).slice(0, MAX_COMPARE_MODELS);
}

export default async function ComparePage(props: ComparePageProps = {}) {
  const { searchParams } = props;
  const [models, resolvedParams] = await Promise.all([
    getModels(),
    searchParams ??
      Promise.resolve({} as { models?: string | string[]; compare?: string | string[] }),
  ]);
  const validSlugs = new Set(models.map((m) => m.slug));
  const initialSelectedSlugs = parseInitialSlugs(
    resolvedParams.models ?? resolvedParams.compare,
    validSlugs,
  );
  const initialModels = initialSelectedSlugs
    .map((slug) => models.find((m) => m.slug === slug))
    .filter((m): m is (typeof models)[number] => Boolean(m));

  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Compare", path: "/compare" },
  ]);

  const ssrFallback = (
    <div className="space-y-4">
      <div className="border-b border-[var(--line)] pb-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          Compare models ({initialModels.length}/{MAX_COMPARE_MODELS})
        </h1>
        <p className="mt-1 text-sm text-[var(--mute)]">
          {initialModels.length > 0
            ? `Comparing ${initialModels.map((m) => m.name).join(" vs ")}`
            : `Pick up to ${MAX_COMPARE_MODELS} AI models side by side.`}
        </p>
      </div>
      {initialModels.length > 0 && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {initialModels.map((m) => (
            <li
              key={m.slug}
              className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-sm"
            >
              <Link href={`/m/${m.slug}`} className="font-display font-semibold hover:underline">
                {m.name}
              </Link>
              <span className="ml-2 text-xs text-[var(--mute)]">{m.companyName}</span>
            </li>
          ))}
        </ul>
      )}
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
        <Suspense fallback={ssrFallback}>
          <ComparePageClient
            models={slimModelsForClient(models)}
            initialSelectedSlugs={initialSelectedSlugs}
          />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
