export type ModelTabId =
  | "overview"
  | "specs"
  | "cost-calculator"
  | "api-setup"
  | "price-history"
  | "benchmarks";

export interface ModelTabMeta {
  id: ModelTabId;
  label: string;
  aliases: readonly string[];
}

export const MODEL_DETAIL_TABS: readonly ModelTabMeta[] = [
  { id: "overview", label: "Overview", aliases: ["overview-heading"] },
  { id: "specs", label: "Specs", aliases: ["specs-heading"] },
  {
    id: "cost-calculator",
    label: "Cost calculator",
    aliases: ["cost-calculator-heading"],
  },
  { id: "api-setup", label: "API setup", aliases: ["api-snippets-heading"] },
  { id: "price-history", label: "Price history", aliases: ["pricing-heading"] },
  { id: "benchmarks", label: "Benchmarks", aliases: ["benchmarks-heading"] },
];

export function resolveModelTabId(rawHashOrId?: string | null): ModelTabId {
  if (!rawHashOrId) return "overview";
  const normalized = rawHashOrId.trim().replace(/^#/, "").toLowerCase();
  if (!normalized) return "overview";

  for (const tab of MODEL_DETAIL_TABS) {
    if (tab.id === normalized || tab.aliases.includes(normalized)) {
      return tab.id;
    }
  }
  return "overview";
}

export function getNextModelTabIndex(
  currentIndex: number,
  key: string,
  total: number = MODEL_DETAIL_TABS.length,
): number | null {
  if (total <= 0) return null;
  if (key === "ArrowRight") return (currentIndex + 1) % total;
  if (key === "ArrowLeft") return (currentIndex - 1 + total) % total;
  if (key === "Home") return 0;
  if (key === "End") return total - 1;
  return null;
}
