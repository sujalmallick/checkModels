export interface SubpageNavItem {
  href: string;
  label: string;
  match: (pathname: string) => boolean;
}

export const PRIMARY_NAV_ITEMS: SubpageNavItem[] = [
  {
    href: "/benchmarks",
    label: "Benchmarks",
    match: (p) => p.startsWith("/benchmarks"),
  },
  {
    href: "/compare",
    label: "Compare",
    match: (p) => p.startsWith("/compare"),
  },
  {
    href: "/changelog",
    label: "Changelog",
    match: (p) => p.startsWith("/changelog"),
  },
];

export const GUIDE_NAV_ITEMS: SubpageNavItem[] = [
  {
    href: "/use/coding-agents",
    label: "Model Picker",
    match: (p) => p.startsWith("/use/"),
  },
  {
    href: "/glossary",
    label: "Glossary",
    match: (p) => p.startsWith("/glossary"),
  },
];

/**
 * Guide routes (/glossary, /use/*) hide Benchmarks/Compare/Changelog from the
 * subpage header pill so beginners only see Back, Model Picker, and Glossary.
 */
export function getSubpageNavItems(pathname: string): SubpageNavItem[] {
  const isGuidePage = pathname.startsWith("/glossary") || pathname.startsWith("/use/");
  return isGuidePage ? GUIDE_NAV_ITEMS : PRIMARY_NAV_ITEMS;
}
