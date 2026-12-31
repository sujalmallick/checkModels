import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCompanies, getModelsByCompany } from "@/lib/data/repository";
import {
  buildBreadcrumbJsonLd,
  buildCompanySeoMetadata,
  buildItemListJsonLd,
  buildSubpageMetadata,
} from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { CompanyLogo } from "@/components/CompanyLogo";
import { Footer } from "@/components/Footer";
import { StaticModelRow, StaticModelRowHeader } from "@/components/StaticModelRow";
import { SubpageHeader } from "@/components/SubpageHeader";

export const revalidate = 3600;

interface CompanyPageProps {
  params: Promise<{ company: string }>;
}

export async function generateStaticParams() {
  const all = await getCompanies();
  return all.filter((c) => c.slug !== "alibaba-qwen").map((c) => ({ company: c.slug }));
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
  const collectionLd = buildItemListJsonLd({
    name: `${company.name} AI Models`,
    description: company.blurb,
    path: `/c/${company.slug}`,
    items: companyModels.map((m) => ({ name: m.name, path: `/m/${m.slug}` })),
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
          <StaticModelRowHeader />

          {companyModels.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)]/50 px-6 py-10 text-center text-sm text-[var(--mute)]">
              No models are currently listed for {company.name}.
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {companyModels.map((model) => (
                <StaticModelRow key={model.slug} model={model} />
              ))}
            </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
