import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getModel, getModelPriceHistory, getModels } from "@/lib/data/repository";
import { estimateWorkloadCost, formatUsd, WORKLOAD_PRESETS } from "@/lib/calculator";
import { computeBlendedPrice, formatPrice, formatTokens } from "@/lib/pricing";
import { estimateLocalMemory } from "@/lib/hardware-fit";
import {
  formatAccessLabel,
  getSafeExternalUrl,
  isOpenRouterSourceUrl,
  resolveBestFor,
  slimModelsForClient,
} from "@/lib/model-display";
import {
  buildBreadcrumbJsonLd,
  buildModelJsonLd,
  buildModelSeoMetadata,
  buildSubpageMetadata,
} from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CopyApiIdButton } from "@/components/CopyApiIdButton";
import { BenchmarkList } from "@/components/BenchmarkList";
import { ModelBenchmarkGraph } from "@/components/BenchmarkBars";
import { ModelPriceHistoryChart } from "@/components/ModelPriceHistoryChart";
import { ApiCodeSnippets } from "@/components/ApiCodeSnippets";
import { WorkloadCostCalculator } from "@/components/WorkloadCostCalculator";
import { ModelDetailTabs } from "@/components/ModelDetailTabs";
import { MigrationFinder } from "@/components/MigrationFinder";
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
  return buildSubpageMetadata({
    title,
    description,
    path: `/m/${model.slug}`,
    type: "article",
  });
}

export default async function ModelDetailPage({ params }: ModelPageProps) {
  const { model: slug } = await params;
  const [allModels, priceHistory] = await Promise.all([getModels(), getModelPriceHistory(slug)]);
  const slimAllModels = slimModelsForClient(allModels);
  const model = allModels.find((m) => m.slug === slug);
  if (!model) notFound();

  const blended = computeBlendedPrice(model.inputPerMtok, model.outputPerMtok);
  const chatEstimate = estimateWorkloadCost(model, WORKLOAD_PRESETS.chat);
  const chat10kUsd =
    chatEstimate.hasPricing && chatEstimate.perRequestUsd !== null
      ? chatEstimate.perRequestUsd * 10_000
      : null;
  const localMemoryTiers = model.openWeights ? estimateLocalMemory(model.parameterCountB) : null;

  const inputModalitiesLabel =
    model.modalitiesIn.length > 0 ? model.modalitiesIn.join(", ") : "text";
  const outputModalitiesLabel =
    model.modalitiesOut.length > 0 ? model.modalitiesOut.join(", ") : "text";

  const trimmedDescription = model.description?.trim() ?? "";
  const contextClause =
    model.contextTokens !== null ? ` (${formatTokens(model.contextTokens)} context window)` : "";
  const descriptionText =
    trimmedDescription.length > 0
      ? trimmedDescription
      : `${model.companyName} ${model.openWeights ? "open-weights" : "hosted"} model supporting ${inputModalitiesLabel} input and ${outputModalitiesLabel} output${contextClause}.`;

  const isOpenRouterSource =
    model.priceSourcePublisher === "OpenRouter" || isOpenRouterSourceUrl(model.priceSourceUrl);
  const safePriceSourceUrl = getSafeExternalUrl(model.priceSourceUrl);
  const safeProviderDocsUrl = getSafeExternalUrl(model.providerDocsUrl);
  const pricingSourceNote = isOpenRouterSource
    ? model.priceCheckedAt
      ? `Pricing: OpenRouter · ${model.priceCheckedAt}`
      : "Pricing: OpenRouter"
    : model.priceCheckedAt
      ? `Pricing: primary source · ${model.priceCheckedAt}`
      : "Pricing: primary source";

  const perfParts: string[] = [];
  if (model.intelligenceIndex !== null) {
    perfParts.push(`II ${model.intelligenceIndex}`);
  }
  if (model.speedTokensPerSec != null && Number.isFinite(model.speedTokensPerSec)) {
    perfParts.push(`${Math.round(model.speedTokensPerSec)} tok/s`);
  }
  const modalitiesSubline =
    perfParts.length > 0 ? perfParts.join(" · ") : `Released ${model.releasedAt || "—"}`;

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

        <header className="space-y-4 pb-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--mute)]">
            <CompanyLogo slug={model.companySlug} size={20} />
            <Link
              href={`/c/${model.companySlug}`}
              className="touch-target-44 inline-flex items-center uppercase tracking-wider hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            >
              {model.companyName}
            </Link>
          </div>

          <h1 className="font-display text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-5xl">
            {model.name}
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-[var(--mute)]">
            {descriptionText}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <CopyApiIdButton apiId={model.apiId} />
            {safeProviderDocsUrl && (
              <a
                href={safeProviderDocsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="touch-target-44 inline-flex items-center rounded-full bg-[var(--ink)] px-4 py-1.5 text-xs font-medium text-[var(--paper)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
              >
                Provider docs ↗
              </a>
            )}
            <Link
              href={`/compare?models=${model.slug}`}
              className="touch-target-44 inline-flex items-center rounded-full border border-[var(--line)] px-3.5 py-1.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
            >
              Compare model &rarr;
            </Link>
          </div>
        </header>

        <ModelDetailTabs
          panels={{
            overview: (
              <div aria-labelledby="overview-heading">
                <h2 id="overview-heading" className="sr-only">
                  Overview
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">
                      Pricing (1M tokens)
                    </p>
                    <div className="mt-2 space-y-1">
                      <p className="font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
                        {model.inputPerMtok !== null || model.outputPerMtok !== null
                          ? `${formatPrice(model.inputPerMtok)} / ${formatPrice(model.outputPerMtok)}`
                          : "Not published"}
                      </p>
                      <p className="text-xs text-[var(--mute)]">
                        Blended (3:1):{" "}
                        <span className="font-mono text-[var(--ink)]">{formatPrice(blended)}</span>
                      </p>
                      {chat10kUsd !== null && (
                        <p className="text-xs text-[var(--mute)]">
                          Est. 10K chats:{" "}
                          <span className="font-mono text-[var(--ink)]">
                            {formatUsd(chat10kUsd)}
                          </span>
                        </p>
                      )}
                      <p className="text-[11px] text-[var(--mute)]">
                        {safePriceSourceUrl ? (
                          <a
                            href={safePriceSourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-2 hover:text-[var(--ink)]"
                          >
                            {pricingSourceNote} ↗
                          </a>
                        ) : (
                          pricingSourceNote
                        )}
                      </p>
                      {model.lastCheckedAt && model.lastCheckedAt !== model.priceCheckedAt && (
                        <p className="font-mono text-[10px] text-[var(--mute)]">
                          Last checked {model.lastCheckedAt}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">
                      Context &amp; Output
                    </p>
                    <div className="mt-2 space-y-1">
                      <p className="font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
                        {model.contextTokens !== null
                          ? `${formatTokens(model.contextTokens)} context`
                          : "Not published"}
                      </p>
                      <p className="text-xs text-[var(--mute)]">
                        Max output:{" "}
                        <span className="font-mono text-[var(--ink)]">
                          {formatTokens(model.maxOutputTokens)}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">
                      Access &amp; Hosting
                    </p>
                    <div className="mt-2 space-y-1">
                      <p className="text-sm font-semibold text-[var(--ink)]">
                        {formatAccessLabel(model.openWeights, model.license, "Closed")}
                      </p>
                      <p className="font-mono text-xs text-[var(--mute)]">
                        {localMemoryTiers?.[0]
                          ? `${model.parameterCountB}B · ~${localMemoryTiers[0].gb} GB 4-bit`
                          : model.parameterCountB !== null
                            ? `${model.parameterCountB}B parameters`
                            : "Parameter count not published"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">
                      Modalities &amp; Speed
                    </p>
                    <div className="mt-2 space-y-1">
                      <p className="text-sm font-semibold capitalize text-[var(--ink)]">
                        In: {inputModalitiesLabel} · Out: {outputModalitiesLabel}
                      </p>
                      <p className="font-mono text-xs text-[var(--mute)]">{modalitiesSubline}</p>
                    </div>
                  </div>
                </div>
                <MigrationFinder model={model} allModels={slimAllModels} />
              </div>
            ),
            specs: (
              <div aria-labelledby="specs-heading">
                <h2 id="specs-heading" className="font-display text-xl font-semibold">
                  Specifications
                </h2>
                <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-4">
                  <div className="min-w-0">
                    <dt className="text-xs text-[var(--mute)]">Family</dt>
                    <dd className="mt-1 break-words text-[var(--ink)]">
                      {model.family || "Not published"}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-[var(--mute)]">API ID</dt>
                    <dd className="mt-1 break-all font-mono text-xs text-[var(--ink)] sm:text-sm">
                      {model.apiId ?? "Not published"}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-[var(--mute)]">
                      Context window
                      <TermHint termId="context-window" />
                    </dt>
                    <dd className="mt-1 font-mono text-base text-[var(--ink)]">
                      {model.contextTokens !== null
                        ? formatTokens(model.contextTokens)
                        : "Not published"}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-[var(--mute)]">
                      Max output
                      <TermHint termId="tokens" label="Tokens" />
                    </dt>
                    <dd className="mt-1 font-mono text-base text-[var(--ink)]">
                      {model.maxOutputTokens !== null
                        ? formatTokens(model.maxOutputTokens)
                        : "Not published"}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-[var(--mute)]">Input modalities</dt>
                    <dd className="mt-1 capitalize text-[var(--ink)]">{inputModalitiesLabel}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-[var(--mute)]">Output modalities</dt>
                    <dd className="mt-1 capitalize text-[var(--ink)]">{outputModalitiesLabel}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-[var(--mute)]">Released</dt>
                    <dd className="mt-1 font-mono text-[var(--ink)]">
                      {model.releasedAt || "Not published"}
                    </dd>
                  </div>
                  <div className="col-span-2 min-w-0 sm:col-span-1">
                    <dt className="text-xs text-[var(--mute)]">Best for</dt>
                    <dd className="mt-1 break-words text-[var(--ink)]">{resolveBestFor(model)}</dd>
                  </div>
                </dl>

                {model.openWeights && (
                  <div className="mt-6 border-t border-[var(--line)] pt-5">
                    <p className="text-xs font-medium text-[var(--ink)]">
                      Memory to run locally (rough estimate)
                    </p>
                    {localMemoryTiers ? (
                      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {localMemoryTiers.map((tier) => (
                          <div
                            key={tier.id}
                            className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5"
                          >
                            <p className="text-[11px] uppercase tracking-wider text-[var(--mute)]">
                              {tier.label}
                            </p>
                            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--ink)]">
                              ~{tier.gb} GB
                            </p>
                            <p className="mt-0.5 text-xs text-[var(--mute)]">{tier.fit}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-[var(--mute)]">
                        Parameter count not published; cannot estimate memory.
                      </p>
                    )}
                  </div>
                )}
              </div>
            ),
            "cost-calculator": (
              <div aria-labelledby="cost-calculator-heading">
                <WorkloadCostCalculator
                  models={[model]}
                  allModels={slimAllModels}
                  defaultExpanded
                />
              </div>
            ),
            "api-setup": (
              <div aria-labelledby="api-snippets-heading">
                <ApiCodeSnippets model={model} />
              </div>
            ),
            "price-history": (
              <div aria-labelledby="pricing-heading">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h2 id="pricing-heading" className="font-display text-xl font-semibold">
                      Price history (per 1M tokens)
                    </h2>
                    {model.lastCheckedAt && (
                      <p className="mt-1 font-mono text-[11px] text-[var(--mute)]">
                        Last checked {model.lastCheckedAt}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <a
                      href={`/api/v1/models/${model.slug}/history`}
                      download={`${model.slug}-history.json`}
                      title="Download JSON containing prices, benchmarks, and changelog events"
                      className="touch-target-44 inline-flex items-center text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
                    >
                      Download JSON
                    </a>
                    {safePriceSourceUrl && (
                      <a
                        href={safePriceSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
                      >
                        Pricing source ↗
                      </a>
                    )}
                  </div>
                </div>

                <div className="mt-4 space-y-4">
                  <ModelPriceHistoryChart history={priceHistory} />

                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Price history table"
                    className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                  >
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
                                    ((row.blendedPerMtok - prev.blendedPerMtok) /
                                      prev.blendedPerMtok) *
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
                              isOpenRouterSourceUrl(model.priceSourceUrl)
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
                            <td className="whitespace-nowrap py-3 pr-4 font-mono">
                              {formatPrice(blended)}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ),
            benchmarks: (
              <div aria-labelledby="benchmarks-heading">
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
                  <ModelBenchmarkGraph model={model} allModels={slimAllModels} />
                  <BenchmarkList scores={model.scores} />
                </div>
              </div>
            ),
          }}
        />
      </main>
      <Footer />
    </div>
  );
}
