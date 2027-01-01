import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getModels } from "@/lib/data/repository";
import { getBenchmarkCoverage, slimModelsForClient } from "@/lib/model-display";
import { CANONICAL_ROUTES, USE_CASE_NAV_LINKS } from "@/lib/navigation";
import {
  buildBreadcrumbJsonLd,
  buildItemListJsonLd,
  buildSubpageMetadata,
  USE_CASE_PAGES,
} from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { Footer } from "@/components/Footer";
import { StaticModelRow, StaticModelRowHeader } from "@/components/StaticModelRow";
import { SubpageHeader } from "@/components/SubpageHeader";
import { UseCasePickerHelper } from "@/components/UseCasePickerHelper";

export const revalidate = 3600;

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
  const coverage = getBenchmarkCoverage(allModels);
  const matchingModels = allModels.filter(entry.filter);
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: entry.title, path: `/use/${entry.slug}` },
  ]);
  const collectionLd = buildItemListJsonLd({
    name: entry.title,
    description: entry.summary,
    path: `/use/${entry.slug}`,
    items: matchingModels.map((m) => ({ name: m.name, path: `/m/${m.slug}` })),
  });

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(collectionLd) }}
      />
      <SubpageHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <nav aria-label="Use-case guides" className="mb-6 flex flex-wrap gap-2">
          {USE_CASE_NAV_LINKS.map((item) => {
            const active = item.slug === entry.slug;
            return (
              <Link
                key={item.slug}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-[34px] items-center rounded-full border px-3.5 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ${
                  active
                    ? "border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--paper)]"
                    : "border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <header className="space-y-3 border-b border-[var(--line)] pb-8">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            Use-case guide
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight">{entry.title}</h1>
          <p className="max-w-2xl text-base text-[var(--mute)]">{entry.summary}</p>
          <p
            role="note"
            className="inline-flex max-w-2xl items-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--mute)]"
          >
            Ranked among models with verified benchmark scores ({coverage.scored} of{" "}
            {coverage.total}). Newer models without verified scores are not ranked yet.
          </p>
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

        <section aria-labelledby="curated-directory-heading" className="mt-10 pt-2">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line)] pb-3">
            <div>
              <h2 id="curated-directory-heading" className="font-display text-xl font-semibold">
                Curated directory ({matchingModels.length})
              </h2>
              <p className="mt-0.5 text-xs text-[var(--mute)]">
                Every model matching this guide&apos;s criteria, independent of the quick picker
                filters above.
              </p>
            </div>
            <Link
              href={CANONICAL_ROUTES.list.href}
              className="text-xs text-[var(--mute)] underline underline-offset-2 hover:text-[var(--ink)]"
            >
              Browse full {CANONICAL_ROUTES.list.label.toLowerCase()} &rarr;
            </Link>
          </div>

          {matchingModels.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-6 py-10 text-center text-sm text-[var(--mute)]">
              No models currently match this use case. Browse{" "}
              <Link href={CANONICAL_ROUTES.list.href} className="text-[var(--ink)] underline">
                all models
              </Link>{" "}
              instead.
            </div>
          ) : (
            <>
              <StaticModelRowHeader />
              <div className="divide-y divide-[var(--line)]">
                {matchingModels.map((model) => (
                  <StaticModelRow key={model.slug} model={model} showCompany />
                ))}
              </div>
            </>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
