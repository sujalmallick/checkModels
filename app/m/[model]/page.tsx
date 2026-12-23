import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getModel, getModelPriceHistory, getModels } from "@/lib/data/repository";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";
import { buildBreadcrumbJsonLd, buildModelJsonLd, buildModelSeoMetadata } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CopyApiIdButton } from "@/components/CopyApiIdButton";
import { BenchmarkList } from "@/components/BenchmarkList";
import { ModelBenchmarkGraph } from "@/components/BenchmarkBars";
import { ModelPriceHistoryChart } from "@/components/ModelPriceHistoryChart";
import { ApiCodeSnippets } from "@/components/ApiCodeSnippets";
import { WorkloadCostCalculator } from "@/components/WorkloadCostCalculator";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";
import { TermHint } from "@/components/TermHint";

export const revalidate = 300;

interface ModelPageProps {
  params: Promise<{ model: string }>;
}

export async function generateStaticParams() {
  const all = await getModels();
  return all.map((m) => ({ model: m.slug }));
}

export async function generateMetadata({ params }: ModelPageProps): Promise<Metadata> {
  const { model: slug } = await params;
  const model = await getModel(slug);
  if (!model) return { title: "Model not found | checkModels" };
  const { title, description } = buildModelSeoMetadata(model);
  return {
    title,
    description,
    alternates: { canonical: `/m/${model.slug}` },
    openGraph: {
      title,
      description,
      type: "article",
    },
  };
}

export default async function ModelDetailPage({ params }: ModelPageProps) {
  const { model: slug } = await params;
  const [model, allModels, priceHistory] = await Promise.all([
    getModel(slug),
    getModels(),
    getModelPriceHistory(slug),
  ]);
  if (!model) notFound();

  const blended = computeBlendedPrice(model.inputPerMtok, model.outputPerMtok);
  const ramEstimateGb =
    model.openWeights && model.parameterCountB !== null
      ? Math.round(model.parameterCountB * 0.5 + 2)
      : null;
  const jsonLd = buildModelJsonLd(model);
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: model.companyName, path: `/c/${model.companySlug}` },
    { name: model.name, path: `/m/${model.slug}` },
  ]);

  return (
    <div className="min-h-screen">
      <SubpageHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(jsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbLd) }}
        />

        <div className="mb-6 text-xs text-[var(--mute)]">
          <Link
            href={`/?view=list&company=${model.companySlug}`}
            className="touch-target-44 inline-flex items-center gap-1.5 font-medium text-[var(--ink)] hover:underline underline-offset-4"
          >
            &larr; Back to {model.companyName} in Model list
          </Link>
        </div>

        <header className="space-y-4 border-b border-[var(--line)] pb-8">
          <div className="flex items-center gap-2.5 text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            <CompanyLogo slug={model.companySlug} size={20} />
            <Link href={`/c/${model.companySlug}`} className="touch-target-44 hover:text-[var(--ink)]">
              {model.companyName}
            </Link>
            <span aria-hidden="true">·</span>
            <span>{model.tier}</span>
          </div>

          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">
            {model.name}
          </h1>
          <p className="max-w-2xl text-base text-[var(--mute)]">{model.description}</p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <CopyApiIdButton apiId={model.apiId} />
            <a
              href={model.providerDocsUrl}
              target="_blank"
              rel="noreferrer"
              className="touch-target-44 rounded-full bg-[var(--ink)] px-4 py-1.5 text-xs font-medium text-[var(--paper)] transition-opacity hover:opacity-90"
            >
              Provider docs ↗
            </a>
            <Link
              href={`/compare?models=${model.slug}`}
              className="touch-target-44 rounded-full border border-[var(--line)] px-3.5 py-1.5 text-xs hover:border-[var(--ink)]"
            >
              Compare model &rarr;
            </Link>
          </div>
        </header>

        {/* Specifications */}
        <section aria-labelledby="specs-heading" className="border-b border-[var(--line)] py-8">
          <h2 id="specs-heading" className="font-display text-xl font-semibold">
            Specifications
          </h2>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-[var(--mute)]">
                Context window
                <TermHint termId="context-window" />
              </dt>
              <dd className="mt-1 font-mono text-base">{formatTokens(model.contextTokens)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">
                Max output
                <TermHint termId="tokens" label="Tokens" />
              </dt>
              <dd className="mt-1 font-mono text-base">{formatTokens(model.maxOutputTokens)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">Input modalities</dt>
              <dd className="mt-1 capitalize">{model.modalitiesIn.join(", ")}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">Output modalities</dt>
              <dd className="mt-1 capitalize">{model.modalitiesOut.join(", ")}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">Parameters</dt>
              <dd className="mt-1 font-mono">
                {model.parameterCountB !== null ? `${model.parameterCountB}B` : "Not published"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">
                Access &amp; license
                <TermHint termId="open-weights" />
              </dt>
              <dd className="mt-1">
                {model.openWeights ? `Open weights (${model.license ?? "Unknown"})` : "API only"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">Released</dt>
              <dd className="mt-1 font-mono">{model.releasedAt}</dd>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <dt className="text-xs text-[var(--mute)]">Best for</dt>
              <dd className="mt-1 break-words">{model.bestFor}</dd>
            </div>
          </dl>

          {model.openWeights && (
            <p className="mt-5 text-xs text-[var(--mute)]">
              <strong className="text-[var(--ink)]">Can I run it locally?</strong>{" "}
              {ramEstimateGb !== null
                ? `Rough 4-bit estimate: ~${ramEstimateGb} GB unified/VRAM (4 bits/weight + ~2 GB overhead).`
                : "Parameter count not published; cannot estimate memory."}
            </p>
          )}
        </section>

        {/* API Snippets */}
        <section aria-labelledby="api-snippets-heading" className="border-b border-[var(--line)] py-8">
          <ApiCodeSnippets model={model} />
        </section>

        {/* Workload Cost Calculator */}
        <section
          aria-labelledby="cost-calculator-heading"
          className="border-b border-[var(--line)] py-8"
        >
          <WorkloadCostCalculator models={[model]} allModels={allModels} />
        </section>

        {/* Price History */}
        <section aria-labelledby="pricing-heading" className="border-b border-[var(--line)] py-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="pricing-heading" className="font-display text-xl font-semibold">
              Price history (per 1M tokens)
            </h2>
            <a
              href={model.priceSourceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
            >
              Primary pricing source ↗
            </a>
          </div>

          <div className="mt-4 space-y-4">
            <ModelPriceHistoryChart history={priceHistory} />

            <div className="overflow-x-auto">
              <table className="w-full min-w-[460px] border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--mute)] sm:text-xs">
                    <th className="whitespace-nowrap py-2 pr-4">Checked / Effective</th>
                    <th className="whitespace-nowrap py-2 pr-4">
                      Input
                      <TermHint termId="input-vs-output-price" />
                    </th>
                    <th className="whitespace-nowrap py-2 pr-4">Output</th>
                    <th className="whitespace-nowrap py-2 pr-4">Cached Input</th>
                    <th className="whitespace-nowrap py-2 pr-4">
                      Blended (3:1)
                      <TermHint termId="blended-price" />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {priceHistory.length > 0 ? (
                    [...priceHistory].reverse().map((row, idx, arr) => {
                      const prev = arr[idx + 1];
                      const dropPct =
                        prev?.blendedPerMtok &&
                        row.blendedPerMtok !== null &&
                        prev.blendedPerMtok > 0
                          ? Math.round(
                              ((row.blendedPerMtok - prev.blendedPerMtok) / prev.blendedPerMtok) *
                                100,
                            )
                          : null;
                      return (
                        <tr key={row.id} className="border-b border-[var(--line)]">
                          <td className="whitespace-nowrap py-3 pr-4 font-mono text-xs">
                            <span>{row.effectiveFrom}</span>
                            {idx === 0 && row.effectiveTo === null && (
                              <span className="ml-2 rounded border border-[var(--line)] px-1.5 py-0.5 text-[10px] text-[var(--mute)]">
                                Current
                              </span>
                            )}
                            {dropPct !== null && dropPct !== 0 && (
                              <span
                                className={`ml-2 rounded border px-1.5 py-0.5 text-[10px] ${
                                  dropPct < 0
                                    ? "border-emerald-500/40 text-emerald-300"
                                    : "border-amber-500/40 text-amber-300"
                                }`}
                              >
                                {dropPct > 0 ? `+${dropPct}%` : `${dropPct}%`}
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap py-3 pr-4 font-mono">
                            {formatPrice(row.inputPerMtok)}
                          </td>
                          <td className="whitespace-nowrap py-3 pr-4 font-mono">
                            {formatPrice(row.outputPerMtok)}
                          </td>
                          <td className="whitespace-nowrap py-3 pr-4 font-mono">
                            {formatPrice(row.cachedInputPerMtok)}
                          </td>
                          <td className="whitespace-nowrap py-3 pr-4 font-mono">
                            {formatPrice(row.blendedPerMtok)}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr className="border-b border-[var(--line)]">
                      <td className="whitespace-nowrap py-3 pr-4 font-mono text-xs">
                        {model.priceSourcePublisher === "OpenRouter" ||
                        model.priceSourceUrl.includes("openrouter.ai")
                          ? `OpenRouter (${model.priceCheckedAt ?? "date unknown"})`
                          : (model.priceCheckedAt ?? "Price not verified")}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 font-mono">
                        {formatPrice(model.inputPerMtok)}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 font-mono">
                        {formatPrice(model.outputPerMtok)}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 font-mono">
                        {formatPrice(model.cachedInputPerMtok)}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 font-mono">{formatPrice(blended)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Benchmarks */}
        <section aria-labelledby="benchmarks-heading" className="py-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="benchmarks-heading" className="font-display text-xl font-semibold">
              Benchmarks
              <TermHint termId="benchmark" />
            </h2>
            <Link
              href="/benchmarks"
              className="text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
            >
              Lab-reported vs independent scores &rarr;
            </Link>
          </div>
          <div className="mt-4 space-y-6">
            <ModelBenchmarkGraph model={model} allModels={allModels} />
            <BenchmarkList scores={model.scores} />
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
