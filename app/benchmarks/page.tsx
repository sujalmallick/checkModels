import type { Metadata } from "next";
import Link from "next/link";
import { getModels } from "@/lib/data/repository";
import { BENCHMARK_GUIDE, buildBreadcrumbJsonLd } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { BenchmarkLeaderboardBars } from "@/components/BenchmarkBars";
import { CategoryBenchmarksView } from "@/components/CategoryBenchmarksView";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Benchmarks Explained | checkModels",
  description:
    "Plain-English guide to AI model benchmarks, who runs them, and how lab-reported scores differ from independent evaluations.",
  alternates: {
    canonical: "/benchmarks",
  },
};

export default async function BenchmarksPage() {
  const models = await getModels();
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Benchmarks", path: "/benchmarks" },
  ]);
  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbLd) }}
      />
      <SubpageHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <header className="space-y-3 border-b border-[var(--line)] pb-8">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            Methodology
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight">
            Benchmarks explained
          </h1>
          <p className="max-w-2xl text-base text-[var(--mute)]">
            Every score on checkModels cites its source URL, measurement date, and whether it is{" "}
            <strong className="font-medium text-[var(--ink)]">Lab-reported</strong> or{" "}
            <strong className="font-medium text-[var(--ink)]">Independent</strong>. Those two kinds
            are never mixed.
          </p>
        </header>

        <div className="pt-8">
          <CategoryBenchmarksView models={models} />
        </div>

        <div className="mt-10 divide-y divide-[var(--line)] border-t border-[var(--line)]">
          {BENCHMARK_GUIDE.map((bench) => {
            const scoredModels = models.filter((m) =>
              m.scores.some((s) => s.benchmarkSlug === bench.slug),
            );

            return (
              <section key={bench.slug} className="space-y-3 py-8">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-2xl font-semibold">{bench.name}</h2>
                  <a
                    href={bench.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
                  >
                    {bench.publisher} ↗
                  </a>
                </div>
                <p className="text-sm leading-relaxed text-[var(--ink)]/90">
                  {bench.plainDescription}
                </p>

                <BenchmarkLeaderboardBars benchmarkSlug={bench.slug} models={models} />

                {scoredModels.length > 0 && (
                  <ul className="space-y-1 pt-2 text-xs">
                    {scoredModels.map((model) => {
                      const score = model.scores.find((s) => s.benchmarkSlug === bench.slug);
                      if (!score) return null;
                      return (
                        <li key={model.slug} className="flex flex-wrap items-baseline gap-3">
                          <Link
                            href={`/m/${model.slug}`}
                            className="font-medium underline underline-offset-2 hover:text-[var(--ink)]"
                          >
                            {model.name}
                          </Link>
                          <span className="font-mono tabular-nums">{score.valueText}</span>
                          <span className="text-[var(--mute)]">
                            {score.kind === "lab" ? "Lab-reported" : "Independent"} ·{" "}
                            {score.measuredAt}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </main>
      <Footer />
    </div>
  );
}
