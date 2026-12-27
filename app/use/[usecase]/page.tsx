import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getModels } from "@/lib/data/repository";
import { formatTokens } from "@/lib/pricing";
import { formatOpenWeightsInline, resolveBestFor, slimModelsForClient } from "@/lib/model-display";
import { buildBreadcrumbJsonLd, buildSubpageMetadata, USE_CASE_PAGES } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CopyApiIdButton } from "@/components/CopyApiIdButton";
import { Footer } from "@/components/Footer";
import { PriceCell } from "@/components/PriceCell";
import { SubpageHeader } from "@/components/SubpageHeader";
import { UseCasePickerHelper } from "@/components/UseCasePickerHelper";

export const revalidate = 300;

interface UseCasePageProps {
  params: Promise<{ usecase: string }>;
}

export function generateStaticParams() {
  return USE_CASE_PAGES.map((u) => ({ usecase: u.slug }));
}

export async function generateMetadata({ params }: UseCasePageProps): Promise<Metadata> {
  const { usecase } = await params;
  const entry = USE_CASE_PAGES.find((u) => u.slug === usecase);
  if (!entry) return { title: "Use case not found | checkModels" };
  return buildSubpageMetadata({
    title: `${entry.title} | checkModels`,
    description: entry.summary,
    path: `/use/${entry.slug}`,
  });
}

export default async function UseCasePage({ params }: UseCasePageProps) {
  const { usecase } = await params;
  const entry = USE_CASE_PAGES.find((u) => u.slug === usecase);
  if (!entry) notFound();

  const allModels = await getModels();
  const matchingModels = allModels.filter(entry.filter);
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: entry.title, path: `/use/${entry.slug}` },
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
            Use-case guide
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight">{entry.title}</h1>
          <p className="max-w-2xl text-base text-[var(--mute)]">{entry.summary}</p>
          {entry.slug === "run-it-yourself" && (
            <p className="text-xs text-[var(--mute)]">
              Running locally? Open any model&apos;s{" "}
              <span className="text-[var(--ink)]">API setup</span> tab for Ollama commands, or
              browse the{" "}
              <a
                href="https://ollama.com/library"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--ink)] underline underline-offset-2 hover:opacity-80"
              >
                Ollama Library ↗
              </a>
              .
            </p>
          )}
        </header>

        <UseCasePickerHelper models={slimModelsForClient(allModels)} initialUseCase={entry.slug} />

        {matchingModels.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-6 py-10 text-center text-sm text-[var(--mute)]">
            No models currently match this use case. Browse{" "}
            <Link href="/?view=list&company=all" className="text-[var(--ink)] underline">
              all models
            </Link>{" "}
            instead.
          </div>
        ) : (
          <div className="mt-6 divide-y divide-[var(--line)]">
            {matchingModels.map((model) => (
              <article
                key={model.slug}
                className="grid grid-cols-1 items-start gap-3 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto_auto] sm:items-center sm:gap-5"
              >
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <CompanyLogo slug={model.companySlug} size={16} />
                    <Link
                      href={`/m/${model.slug}`}
                      className="font-display text-base font-semibold hover:underline"
                    >
                      {model.name}
                    </Link>
                    <span className="text-xs text-[var(--mute)]">{model.companyName}</span>
                  </div>
                  <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 pl-6 text-xs text-[var(--mute)]">
                    <CopyApiIdButton apiId={model.apiId} compact />
                    {formatOpenWeightsInline(model.openWeights, model.license) && (
                      <span>· {formatOpenWeightsInline(model.openWeights, model.license)}</span>
                    )}
                  </div>
                </div>
                <p className="min-w-0 text-sm text-[var(--ink)]/90">{resolveBestFor(model)}</p>
                <span className="font-mono text-[13px] tabular-nums sm:text-right">
                  {formatTokens(model.contextTokens)}
                </span>
                <PriceCell inputPerMtok={model.inputPerMtok} outputPerMtok={model.outputPerMtok} />
              </article>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
