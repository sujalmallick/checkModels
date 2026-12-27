import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCompanies, getModelsByCompany } from "@/lib/data/repository";
import { formatTokens } from "@/lib/pricing";
import { formatOpenWeightsInline, resolveBestFor } from "@/lib/model-display";
import { buildBreadcrumbJsonLd, buildCompanySeoMetadata, buildSubpageMetadata } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CopyApiIdButton } from "@/components/CopyApiIdButton";
import { PriceCell } from "@/components/PriceCell";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";

export const revalidate = 300;

interface CompanyPageProps {
  params: Promise<{ company: string }>;
}

export async function generateStaticParams() {
  const all = await getCompanies();
  return all.map((c) => ({ company: c.slug }));
}

export async function generateMetadata({ params }: CompanyPageProps): Promise<Metadata> {
  const { company: slug } = await params;
  const allCompanies = await getCompanies();
  const company = allCompanies.find((c) => c.slug === slug);
  if (!company) return { title: "Company not found | checkModels" };
  const companyModels = await getModelsByCompany(company.slug);
  const { title, description } = buildCompanySeoMetadata(company, companyModels.length);
  return buildSubpageMetadata({
    title,
    description,
    path: `/c/${company.slug}`,
  });
}

export default async function CompanyPage({ params }: CompanyPageProps) {
  const { company: slug } = await params;
  const [allCompanies, companyModels] = await Promise.all([
    getCompanies(),
    getModelsByCompany(slug),
  ]);
  const company = allCompanies.find((c) => c.slug === slug);
  if (!company) notFound();
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: company.name, path: `/c/${company.slug}` },
  ]);

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbLd) }}
      />
      <SubpageHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <header className="space-y-4 border-b border-[var(--line)] pb-8">
          <div className="flex items-center gap-3">
            <CompanyLogo slug={company.slug} size={28} />
            <h1 className="font-display text-4xl font-semibold tracking-tight">{company.name}</h1>
          </div>
          <p className="text-base text-[var(--mute)]">{company.blurb}</p>

          {company.guide.trim().length > 0 && (
            <div className="border-l-2 border-[var(--line)] pl-4">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
                Which one should I use?
              </p>
              <p className="mt-1 max-w-3xl text-sm leading-relaxed text-[var(--ink)]/90">
                {company.guide}
              </p>
            </div>
          )}
        </header>

        <section aria-labelledby="models-heading" className="pt-6">
          <h2 id="models-heading" className="sr-only">
            {company.name} models
          </h2>
          <div className="hidden border-b border-[var(--line)] py-2 text-xs font-medium uppercase tracking-wider text-[var(--mute)] sm:grid sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto_auto] sm:gap-5">
            <span>Model & API ID</span>
            <span>Best for</span>
            <span className="text-right">Context</span>
            <span className="min-w-[120px]">In / Out per 1M</span>
          </div>

          {companyModels.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-6 py-10 text-center text-sm text-[var(--mute)]">
              No models are currently listed for {company.name}.
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {companyModels.map((model) => (
                <article
                  key={model.slug}
                  className="grid grid-cols-1 items-start gap-3 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto_auto] sm:items-center sm:gap-5"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/m/${model.slug}`}
                      className="font-display text-base font-semibold hover:underline"
                    >
                      {model.name}
                    </Link>
                    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-[var(--mute)]">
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
                  <PriceCell
                    inputPerMtok={model.inputPerMtok}
                    outputPerMtok={model.outputPerMtok}
                  />
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
