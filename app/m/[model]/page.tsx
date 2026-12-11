import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MODELS } from "@/lib/data/models";
import { getModel } from "@/lib/data/repository";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";
import { buildModelJsonLd, buildModelSeoMetadata } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CopyApiIdButton } from "@/components/CopyApiIdButton";
import { BenchmarkList } from "@/components/BenchmarkList";
import { SubpageHeader } from "@/components/SubpageHeader";

interface ModelPageProps {
  params: Promise<{ model: string }>;
}

export function generateStaticParams() {
  return MODELS.map((m) => ({ model: m.slug }));
}

export async function generateMetadata({ params }: ModelPageProps): Promise<Metadata> {
  const { model: slug } = await params;
  const model = await getModel(slug);
  if (!model) return { title: "Model not found | checkModels" };
  const { title, description } = buildModelSeoMetadata(model);
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "article",
    },
  };
}

export default async function ModelDetailPage({ params }: ModelPageProps) {
  const { model: slug } = await params;
  const model = await getModel(slug);
  if (!model) notFound();

  const blended = computeBlendedPrice(model.inputPerMtok, model.outputPerMtok);
  const ramEstimateGb =
    model.openWeights && model.parameterCountB !== null
      ? Math.round(model.parameterCountB * 0.5 + 2)
      : null;
  const jsonLd = buildModelJsonLd(model);

  return (
    <div className="min-h-screen">
      <SubpageHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(jsonLd) }}
        />

        <nav aria-label="Breadcrumb" className="mb-6 text-xs text-[var(--mute)]">
          <Link href="/" className="hover:text-[var(--ink)]">
            Home
          </Link>
          <span className="mx-2">/</span>
          <Link href={`/c/${model.companySlug}`} className="hover:text-[var(--ink)]">
            {model.companyName}
          </Link>
          <span className="mx-2">/</span>
          <span className="text-[var(--ink)]">{model.name}</span>
        </nav>

        <header className="space-y-4 border-b border-[var(--line)] pb-8">
          <div className="flex items-center gap-2.5 text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            <CompanyLogo slug={model.companySlug} size={20} />
            <Link href={`/c/${model.companySlug}`} className="hover:text-[var(--ink)]">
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
              className="rounded-full bg-[var(--ink)] px-4 py-1.5 text-xs font-medium text-[var(--paper)] transition-opacity hover:opacity-90"
            >
              Provider docs ↗
            </a>
            <Link
              href={`/?compare=${model.slug}`}
              className="rounded-full border border-[var(--line)] px-3.5 py-1.5 text-xs hover:border-[var(--ink)]"
            >
              Compare in app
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
              <dt className="text-xs text-[var(--mute)]">Context window</dt>
              <dd className="mt-1 font-mono text-base">{formatTokens(model.contextTokens)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">Max output</dt>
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
              <dt className="text-xs text-[var(--mute)]">Access & license</dt>
              <dd className="mt-1">
                {model.openWeights ? `Open weights (${model.license ?? "Unknown"})` : "API only"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">Released</dt>
              <dd className="mt-1 font-mono">{model.releasedAt}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--mute)]">Best for</dt>
              <dd className="mt-1">{model.bestFor}</dd>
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

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line)] text-xs uppercase tracking-wider text-[var(--mute)]">
                  <th className="py-2 pr-4">Checked / Effective</th>
                  <th className="py-2 pr-4">Input</th>
                  <th className="py-2 pr-4">Output</th>
                  <th className="py-2 pr-4">Cached Input</th>
                  <th className="py-2 pr-4">Blended (3:1)</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-[var(--line)]">
                  <td className="py-3 pr-4 font-mono text-xs">{model.priceCheckedAt}</td>
                  <td className="py-3 pr-4 font-mono">{formatPrice(model.inputPerMtok)}</td>
                  <td className="py-3 pr-4 font-mono">{formatPrice(model.outputPerMtok)}</td>
                  <td className="py-3 pr-4 font-mono">{formatPrice(model.cachedInputPerMtok)}</td>
                  <td className="py-3 pr-4 font-mono">{formatPrice(blended)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Benchmarks */}
        <section aria-labelledby="benchmarks-heading" className="py-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="benchmarks-heading" className="font-display text-xl font-semibold">
              Benchmarks
            </h2>
            <Link
              href="/benchmarks"
              className="text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
            >
              How benchmarks work
            </Link>
          </div>
          <div className="mt-4">
            <BenchmarkList scores={model.scores} />
          </div>
        </section>
      </main>
    </div>
  );
}
