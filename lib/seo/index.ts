import type { CompanyItem, ModelItem } from "@/lib/data/types";
import { getSafeExternalUrl } from "@/lib/model-display";
import {
  computeBlendedPrice,
  formatPrice,
  formatTokens,
  hasPublishedTokenPrice,
} from "@/lib/pricing";

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://checkmodels.dev").replace(
  /\/+$/,
  "",
);

export interface BenchmarkDirectoryEntry {
  slug: string;
  name: string;
  publisher: string;
  kind: "independent" | "lab";
  url: string;
  plainDescription: string;
}

export const BENCHMARK_GUIDE: BenchmarkDirectoryEntry[] = [
  {
    slug: "livebench-overall",
    name: "LiveBench Overall",
    publisher: "LiveBench (CC BY 4.0)",
    kind: "independent",
    url: "https://livebench.ai/",
    plainDescription:
      "Unweighted average across LiveBench's contamination-free monthly evaluations (coding, reasoning, math, data analysis, language, and instruction following), scored objectively without LLM-as-a-judge.",
  },
  {
    slug: "livebench-coding",
    name: "LiveBench Coding",
    publisher: "LiveBench (CC BY 4.0)",
    kind: "independent",
    url: "https://livebench.ai/",
    plainDescription:
      "Contamination-free code generation and completion tasks sourced from recent problems and graded by automated test suites.",
  },
  {
    slug: "livebench-agentic-coding",
    name: "LiveBench Agentic Coding",
    publisher: "LiveBench (CC BY 4.0)",
    kind: "independent",
    url: "https://livebench.ai/",
    plainDescription:
      "Multi-step coding tasks across JavaScript, TypeScript, and Python designed to evaluate iterative debugging and tool-using coding agents.",
  },
  {
    slug: "aa-intelligence-index",
    name: "Artificial Analysis Intelligence Index",
    publisher: "Artificial Analysis",
    kind: "independent",
    url: "https://artificialanalysis.ai/",
    plainDescription:
      "Composite independent intelligence score published by Artificial Analysis for comparing overall model capability alongside pricing and speed on checkModels.",
  },
  {
    slug: "swe-bench-verified",
    name: "SWE-bench Verified",
    publisher: "OpenAI / Princeton (human-verified subset)",
    kind: "lab",
    url: "https://www.swebench.com/",
    plainDescription:
      "Measures how often a model can resolve real-world Python GitHub issues in isolated repositories with passing unit tests. Scores on checkModels are marked Lab-reported when taken from a provider's release post.",
  },
];

export interface UseCasePageData {
  slug: string;
  title: string;
  summary: string;
  filter: (model: ModelItem) => boolean;
}

export const USE_CASE_PAGES: UseCasePageData[] = [
  {
    slug: "coding-agents",
    title: "Best AI Models for Coding Agents",
    summary:
      "Models tuned for multi-file edits, tool calling, diff generation, and autonomous repository debugging.",
    filter: (m) =>
      m.bestFor.toLowerCase().includes("coding") ||
      m.bestFor.toLowerCase().includes("code") ||
      m.bestFor.toLowerCase().includes("tool"),
  },
  {
    slug: "cheapest-high-volume",
    title: "Cheapest High-Volume AI Models",
    summary:
      "Fast, low-cost models priced at $2.50 per 1M output tokens or less for extraction, routing, and large pipelines.",
    filter: (m) =>
      hasPublishedTokenPrice(m.inputPerMtok, m.outputPerMtok) &&
      m.outputPerMtok !== null &&
      m.outputPerMtok > 0 &&
      m.outputPerMtok <= 2.5,
  },
  {
    slug: "run-it-yourself",
    title: "Open-Weights AI Models You Can Run Yourself",
    summary:
      "Models with published weights and licenses (MIT, Apache 2.0, Llama Community) for local or self-hosted inference.",
    filter: (m) => m.openWeights,
  },
  {
    slug: "long-context",
    title: "Long-Context AI Models (1M+ Tokens)",
    summary:
      "Models supporting 1M+ token context windows for entire codebases, long PDFs, audio, and video.",
    filter: (m) => m.contextTokens !== null && m.contextTokens >= 1_000_000,
  },
];

export function buildSubpageMetadata(params: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
  alternatesTypes?: Record<string, string>;
}) {
  const canonicalUrl = `${SITE_URL}${params.path}`;
  return {
    title: params.title,
    description: params.description,
    alternates: {
      canonical: params.path,
      types: {
        "application/rss+xml": "/rss.xml",
        ...(params.alternatesTypes ?? {}),
      },
    },
    openGraph: {
      title: params.title,
      description: params.description,
      url: canonicalUrl,
      siteName: "checkModels",
      locale: "en_US",
      type: params.type ?? "website",
    },
    twitter: {
      card: "summary_large_image" as const,
      title: params.title,
      description: params.description,
    },
  };
}

export function buildModelSeoMetadata(model: ModelItem) {
  const title = `${model.name} (${model.companyName}) — Pricing, Context & Benchmarks | checkModels`;
  const priceSummary = hasPublishedTokenPrice(model.inputPerMtok, model.outputPerMtok)
    ? `${formatPrice(model.inputPerMtok)}/${formatPrice(model.outputPerMtok)} per 1M tokens`
    : "pricing unpublished";
  const ctxSummary = model.contextTokens
    ? `${formatTokens(model.contextTokens)} context`
    : "context unpublished";
  const description = `${model.name} by ${model.companyName}: ${priceSummary}, ${ctxSummary}. ${model.bestFor}.`;

  return { title, description };
}

export function buildCompanySeoMetadata(company: CompanyItem, count: number) {
  const title = `${company.name} AI Models (${count}) — Guide & Pricing | checkModels`;
  const description = `${company.blurb} Compare ${count} ${company.name} models by API pricing, context window, and benchmarks.`;
  return { title, description };
}

export function buildModelJsonLd(model: ModelItem) {
  const description =
    model.description?.trim() || model.bestFor?.trim() || `${model.name} by ${model.companyName}.`;
  const releasedAt =
    model.releasedAt && model.releasedAt.trim() !== "" && model.releasedAt.trim() !== "—"
      ? model.releasedAt.trim()
      : null;
  const modifiedCandidate = model.priceCheckedAt?.trim() || releasedAt;
  const dateModified = modifiedCandidate && modifiedCandidate !== "—" ? modifiedCandidate : null;

  const base: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: model.name,
    applicationCategory: "DeveloperApplication",
    operatingSystem: model.openWeights ? "Cross-platform (Open Weights / API)" : "Cloud API",
    description,
    url: `${SITE_URL}/m/${model.slug}`,
    ...(releasedAt ? { datePublished: releasedAt } : {}),
    ...(dateModified ? { dateModified } : {}),
    creator: {
      "@type": "Organization",
      name: model.companyName,
    },
  };

  if (model.inputPerMtok !== null && model.outputPerMtok !== null) {
    const blended = computeBlendedPrice(model.inputPerMtok, model.outputPerMtok);
    const blendedNote = blended !== null ? ` (3:1 blended ${formatPrice(blended)}/1M)` : "";
    const safePriceSourceUrl = getSafeExternalUrl(model.priceSourceUrl);

    base.offers = {
      "@type": "Offer",
      priceCurrency: "USD",
      description: `Variable token-based pricing (not a flat fee): Input ${formatPrice(model.inputPerMtok)} / Output ${formatPrice(model.outputPerMtok)} per 1M tokens${blendedNote}.`,
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        description: "Output token rate per 1M tokens; input tokens are billed separately.",
        price: model.outputPerMtok,
        priceCurrency: "USD",
        referenceQuantity: {
          "@type": "QuantitativeValue",
          value: 1_000_000,
          unitText: "output tokens",
        },
      },
      ...(safePriceSourceUrl ? { url: safePriceSourceUrl } : {}),
    };
  }

  return base;
}

export function buildWebSiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "checkModels",
    url: SITE_URL,
    description:
      "Fast, minimal public directory to compare AI models by pricing, context, capabilities, and verified benchmarks.",
  };
}

export function buildBreadcrumbJsonLd(items: Array<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: `${SITE_URL}${item.path}`,
    })),
  };
}

export function buildItemListJsonLd(params: {
  name: string;
  description: string;
  path: string;
  items: Array<{ name: string; path: string }>;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: params.name,
    description: params.description,
    url: `${SITE_URL}${params.path}`,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: params.items.length,
      itemListElement: params.items.map((item, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: item.name,
        url: `${SITE_URL}${item.path}`,
      })),
    },
  };
}
