import type { ModelItem } from "@/lib/data/types";

export interface PickOrbitModelsOptions {
  count?: number;
  rng?: () => number;
  exclude?: string[];
}

function fisherYatesShuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function isEligibleOrbitModel(model: ModelItem): boolean {
  if (!model.slug || !model.name) return false;
  const status = (model as ModelItem & { status?: string | null }).status;
  if (status === "pending" || status === "staged" || status === "legacy") return false;
  if (model.modalitiesOut.length > 0 && !model.modalitiesOut.includes("text")) {
    return false;
  }
  return true;
}

/**
 * Picks up to `count` (default 12) eligible models for the Orbit ring using
 * unbiased Fisher-Yates shuffling and company diversity rules.
 */
export function pickOrbitModels(
  models: ModelItem[],
  options: PickOrbitModelsOptions = {},
): ModelItem[] {
  const count = Math.max(0, options.count ?? 12);
  const rng = options.rng ?? Math.random;
  const excludeSet = new Set(options.exclude ?? []);

  if (count === 0) return [];

  // Deduplicate eligible models by slug
  const seenSlugs = new Set<string>();
  const eligible: ModelItem[] = [];
  for (const m of models) {
    if (!isEligibleOrbitModel(m) || seenSlugs.has(m.slug)) continue;
    seenSlugs.add(m.slug);
    eligible.push(m);
  }

  if (eligible.length === 0) return [];

  // Group eligible models by company
  const byCompany = new Map<string, ModelItem[]>();
  for (const m of eligible) {
    const list = byCompany.get(m.companySlug) ?? [];
    list.push(m);
    byCompany.set(m.companySlug, list);
  }

  const companySlugs = Array.from(byCompany.keys());

  const pickOneFromCompany = (
    companySlug: string,
    usedSlugs: Set<string>,
    preferFresh: boolean,
  ): ModelItem | null => {
    const pool = (byCompany.get(companySlug) ?? []).filter((m) => !usedSlugs.has(m.slug));
    if (pool.length === 0) return null;
    const freshPool = preferFresh ? pool.filter((m) => !excludeSet.has(m.slug)) : [];
    const candidates = freshPool.length > 0 ? freshPool : pool;
    const shuffled = fisherYatesShuffle(candidates, rng);
    return shuffled[0] ?? null;
  };

  if (companySlugs.length >= count) {
    // Prefer companies that still have at least one non-excluded model when exclude is provided
    const freshCompanies = companySlugs.filter((c) =>
      (byCompany.get(c) ?? []).some((m) => !excludeSet.has(m.slug)),
    );
    const staleCompanies = companySlugs.filter((c) => !freshCompanies.includes(c));
    const orderedCompanies = [
      ...fisherYatesShuffle(freshCompanies, rng),
      ...fisherYatesShuffle(staleCompanies, rng),
    ].slice(0, count);

    const picked: ModelItem[] = [];
    const usedSlugs = new Set<string>();
    for (const c of orderedCompanies) {
      const choice = pickOneFromCompany(c, usedSlugs, true);
      if (choice) {
        usedSlugs.add(choice.slug);
        picked.push(choice);
      }
    }
    return picked;
  }

  // Fewer than `count` companies: 1 per company first, then up to 2 per company
  const picked: ModelItem[] = [];
  const usedSlugs = new Set<string>();
  const countByCompany = new Map<string, number>();

  for (const c of fisherYatesShuffle(companySlugs, rng)) {
    if (picked.length >= count) break;
    const choice = pickOneFromCompany(c, usedSlugs, true);
    if (choice) {
      usedSlugs.add(choice.slug);
      countByCompany.set(c, 1);
      picked.push(choice);
    }
  }

  // Fill remaining slots (prefer non-excluded first, then allow excluded), max 2 per company
  for (const preferFresh of [true, false]) {
    if (picked.length >= count) break;
    const remaining = fisherYatesShuffle(
      eligible.filter((m) => {
        if (usedSlugs.has(m.slug)) return false;
        if (preferFresh && excludeSet.has(m.slug)) return false;
        return (countByCompany.get(m.companySlug) ?? 0) < 2;
      }),
      rng,
    );

    for (const m of remaining) {
      if (picked.length >= count) break;
      const curCount = countByCompany.get(m.companySlug) ?? 0;
      if (curCount >= 2) continue;
      usedSlugs.add(m.slug);
      countByCompany.set(m.companySlug, curCount + 1);
      picked.push(m);
    }
  }

  return picked;
}
