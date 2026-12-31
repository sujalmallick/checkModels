import { isLegacyGenerationSlug } from "@/lib/calculator";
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
  const status = (model as ModelItem & { status?: string | null }).status?.trim().toLowerCase();
  if (status && status !== "active") return false;
  if (isLegacyGenerationSlug(model.slug)) return false;
  if (
    model.modalitiesOut.length > 0 &&
    !model.modalitiesOut.some((m) => m.trim().toLowerCase() === "text")
  ) {
    return false;
  }
  return true;
}

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_LATEST_PER_COMPANY = 4;

function parseReleasedAtMs(releasedAt: string | null | undefined): number | null {
  if (!releasedAt) return null;
  const trimmed = releasedAt.trim();
  if (!trimmed || trimmed === "—") return null;
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed) && !/\d{4}/.test(trimmed)) {
    return null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Extracts a comparable generation/version number from a model display name
 * (e.g. "Gemini 4 Hydrogen" -> 4, "GPT-6.3 Astra" -> 6.3, "Qwen4-Max" -> 4)
 * while ignoring parameter counts (e.g. 235B), dates, and synthetic test suffixes.
 */
export function extractModelVersionScore(name: string): number {
  const cleaned = name
    .replace(/\b(?:lab|model|test|sample|item)[-_]\d+(?:\.\d+)?\b/gi, " ")
    .replace(/(?<![\d.])\d+(?:\.\d+)?[bmkt]\b/gi, " ")
    .replace(/\b\d{4}(?:[-/]\d{2}(?:[-/]\d{2})?)?\b/g, " ")
    .replace(/\b\d{4,}\b/g, " ");

  const match = /\d+(?:\.\d+)?/.exec(cleaned);
  if (!match) return 0;
  const parsed = Number.parseFloat(match[0]);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface RankedOrbitModel {
  model: ModelItem;
  releasedMs: number;
  versionScore: number;
}

function selectLatestCompanyModels(companyModels: ModelItem[]): ModelItem[] {
  if (companyModels.length <= 1) return companyModels;

  let maxReleasedMs: number | null = null;
  const parsedDates = companyModels.map((model) => {
    const ms = parseReleasedAtMs(model.releasedAt);
    if (ms !== null && (maxReleasedMs === null || ms > maxReleasedMs)) {
      maxReleasedMs = ms;
    }
    return ms;
  });

  const recent: RankedOrbitModel[] = [];
  for (let i = 0; i < companyModels.length; i++) {
    const model = companyModels[i]!;
    const ms = parsedDates[i] ?? null;

    if (maxReleasedMs !== null) {
      if (ms === null) continue;
      if (maxReleasedMs - ms > NINETY_DAYS_MS) continue;
    }

    recent.push({
      model,
      releasedMs: ms ?? 0,
      versionScore: extractModelVersionScore(model.name),
    });
  }

  if (recent.length === 0) return companyModels;

  recent.sort((a, b) => {
    if (b.releasedMs !== a.releasedMs) return b.releasedMs - a.releasedMs;
    return b.versionScore - a.versionScore;
  });

  if (recent.length <= MAX_LATEST_PER_COMPANY) {
    return recent.map((item) => item.model);
  }

  const cutoff = recent[MAX_LATEST_PER_COMPANY - 1]!;
  return recent
    .filter(
      (item, idx) =>
        idx < MAX_LATEST_PER_COMPANY ||
        (item.releasedMs === cutoff.releasedMs && item.versionScore === cutoff.versionScore),
    )
    .map((item) => item.model);
}

/**
 * Picks up to `count` (default 12) eligible models for the Orbit ring using
 * unbiased Fisher-Yates shuffling, latest-per-company filtering, and company diversity rules.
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

  // Group eligible models by company and keep only each company's latest active releases
  const groupedByCompany = new Map<string, ModelItem[]>();
  for (const m of eligible) {
    const list = groupedByCompany.get(m.companySlug) ?? [];
    list.push(m);
    groupedByCompany.set(m.companySlug, list);
  }

  const byCompany = new Map<string, ModelItem[]>();
  const latestEligible: ModelItem[] = [];
  for (const [companySlug, companyModels] of groupedByCompany.entries()) {
    const latest = selectLatestCompanyModels(companyModels);
    byCompany.set(companySlug, latest);
    latestEligible.push(...latest);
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
      latestEligible.filter((m) => {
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
