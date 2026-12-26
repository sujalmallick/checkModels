import type { ModelToolIconId } from "@/components/ModelToolIcon";

export interface SubpageNavItem {
  id: ModelToolIconId;
  href: string;
  label: string;
  match: (pathname: string) => boolean;
}

export const MODEL_TOOL_NAV_ITEMS: SubpageNavItem[] = [
  {
    id: "picker",
    href: "/use/coding-agents",
    label: "Model Picker",
    match: (p) => p.startsWith("/use/"),
  },
  {
    id: "benchmarks",
    href: "/benchmarks",
    label: "Benchmarks",
    match: (p) => p.startsWith("/benchmarks"),
  },
  {
    id: "glossary",
    href: "/glossary",
    label: "Glossary",
    match: (p) => p.startsWith("/glossary"),
  },
  {
    id: "analytics",
    href: "/?view=explore",
    label: "Analytics",
    match: () => false,
  },
];

/**
 * Consistent tool navigation shown across Model Picker, Benchmarks, Glossary,
 * Analytics, and other subpages.
 */
export function getSubpageNavItems(): SubpageNavItem[] {
  return MODEL_TOOL_NAV_ITEMS;
}
