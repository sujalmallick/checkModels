import type { ModelToolIconId } from "@/components/ModelToolIcon";

export type AppViewMode = "orbit" | "list" | "explore";

export interface SubpageNavItem {
  id: ModelToolIconId;
  href: string;
  label: string;
  match: (pathname: string) => boolean;
}

export interface FooterLinkItem {
  href: string;
  label: string;
  view?: AppViewMode;
}

export interface UseCaseNavLink {
  slug: string;
  href: string;
  label: string;
}

export const CANONICAL_ROUTES = {
  orbit: { href: "/", label: "3D Orbit" },
  list: { href: "/?view=list&company=all", label: "Model list" },
  compare: { href: "/compare", label: "Compare" },
  analytics: { href: "/?view=explore", label: "Analytics" },
  benchmarks: { href: "/benchmarks", label: "Benchmarks" },
  useCases: { href: "/use/coding-agents", label: "Use cases" },
  glossary: { href: "/glossary", label: "Glossary" },
  changelog: { href: "/changelog", label: "Changelog" },
  api: { href: "/api/v1/models", label: "JSON API" },
  rss: { href: "/rss.xml", label: "RSS feed" },
  privacy: { href: "/privacy", label: "Privacy" },
  terms: { href: "/terms", label: "Terms" },
} as const;

export const USE_CASE_NAV_LINKS: UseCaseNavLink[] = [
  { slug: "coding-agents", href: "/use/coding-agents", label: "Coding agents" },
  {
    slug: "cheapest-high-volume",
    href: "/use/cheapest-high-volume",
    label: "Cheapest high-volume",
  },
  { slug: "run-it-yourself", href: "/use/run-it-yourself", label: "Run it yourself" },
  { slug: "long-context", href: "/use/long-context", label: "Long context (1M+)" },
];

export const MODEL_TOOL_NAV_ITEMS: SubpageNavItem[] = [
  {
    id: "compare",
    href: CANONICAL_ROUTES.compare.href,
    label: CANONICAL_ROUTES.compare.label,
    match: (p) => p.startsWith("/compare"),
  },
  {
    id: "picker",
    href: CANONICAL_ROUTES.useCases.href,
    label: CANONICAL_ROUTES.useCases.label,
    match: (p) => p.startsWith("/use/"),
  },
  {
    id: "benchmarks",
    href: CANONICAL_ROUTES.benchmarks.href,
    label: CANONICAL_ROUTES.benchmarks.label,
    match: (p) => p.startsWith("/benchmarks"),
  },
  {
    id: "glossary",
    href: CANONICAL_ROUTES.glossary.href,
    label: CANONICAL_ROUTES.glossary.label,
    match: (p) => p.startsWith("/glossary"),
  },
  {
    id: "analytics",
    href: CANONICAL_ROUTES.analytics.href,
    label: CANONICAL_ROUTES.analytics.label,
    match: () => false,
  },
];

export const FOOTER_VIEW_LINKS: FooterLinkItem[] = [
  { href: CANONICAL_ROUTES.orbit.href, label: CANONICAL_ROUTES.orbit.label, view: "orbit" },
  { href: CANONICAL_ROUTES.list.href, label: CANONICAL_ROUTES.list.label, view: "list" },
  { href: CANONICAL_ROUTES.compare.href, label: CANONICAL_ROUTES.compare.label },
  {
    href: CANONICAL_ROUTES.analytics.href,
    label: CANONICAL_ROUTES.analytics.label,
    view: "explore",
  },
];

export const FOOTER_RESOURCE_LINKS: FooterLinkItem[] = [
  { href: CANONICAL_ROUTES.benchmarks.href, label: CANONICAL_ROUTES.benchmarks.label },
  { href: CANONICAL_ROUTES.glossary.href, label: CANONICAL_ROUTES.glossary.label },
  { href: CANONICAL_ROUTES.changelog.href, label: CANONICAL_ROUTES.changelog.label },
  { href: CANONICAL_ROUTES.api.href, label: CANONICAL_ROUTES.api.label },
  { href: CANONICAL_ROUTES.rss.href, label: CANONICAL_ROUTES.rss.label },
  { href: CANONICAL_ROUTES.privacy.href, label: CANONICAL_ROUTES.privacy.label },
  { href: CANONICAL_ROUTES.terms.href, label: CANONICAL_ROUTES.terms.label },
];

/**
 * Consistent tool navigation shown across Compare, Use cases, Benchmarks,
 * Glossary, Analytics, and other subpages.
 */
export function getSubpageNavItems(): SubpageNavItem[] {
  return MODEL_TOOL_NAV_ITEMS;
}
