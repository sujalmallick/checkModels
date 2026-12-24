import type { Metadata } from "next";
import { GLOSSARY_CATEGORIES, GLOSSARY_TERMS } from "@/lib/glossary";
import { buildBreadcrumbJsonLd, SITE_URL } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";
import { GlossaryBrowser } from "@/components/glossary/GlossaryBrowser";

export const metadata: Metadata = {
  title: "Glossary — Plain-Language AI Terms & Examples | checkModels",
  description:
    "Plain-English definitions and real examples for AI model tokens, pricing, caching, context windows, open weights, MoE, RAG, tool calling, and benchmarks.",
  alternates: {
    canonical: "/glossary",
  },
  openGraph: {
    title: "AI Glossary — Plain-Language Terms & Examples | checkModels",
    description:
      "Searchable guide to AI pricing, speed, open weights, API building blocks, and benchmarks.",
    url: `${SITE_URL}/glossary`,
    type: "website",
  },
};

export default function GlossaryPage() {
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Glossary", path: "/glossary" },
  ]);

  const definedTermSetLd = {
    "@context": "https://schema.org",
    "@type": "DefinedTermSet",
    name: "checkModels AI Glossary",
    url: `${SITE_URL}/glossary`,
    description:
      "Plain-language glossary of AI model pricing, specifications, open weights, API concepts, and benchmarks.",
    hasDefinedTerm: GLOSSARY_TERMS.map((item) => ({
      "@type": "DefinedTerm",
      name: item.term,
      description: item.short,
      url: `${SITE_URL}/glossary#${item.id}`,
    })),
  };

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(definedTermSetLd) }}
      />
      <SubpageHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <header className="space-y-2.5 pb-2">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            Beginner guide
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">
            AI Buzzwords, Explained Simply
          </h1>
          <p className="max-w-2xl text-sm text-[var(--mute)] sm:text-base">
            Short plain-English definitions and real numbers for every pricing, speed, API, and
            benchmark term on checkModels.
          </p>
        </header>

        <GlossaryBrowser categories={GLOSSARY_CATEGORIES} terms={GLOSSARY_TERMS} />
      </main>
      <Footer />
    </div>
  );
}
