import { describe, expect, it } from "vitest";
import type { ModelItem } from "@/lib/data/types";
import { pickOrbitModels } from "@/lib/orbit";

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeModel(slug: string, companySlug: string, extra?: Partial<ModelItem>): ModelItem {
  return {
    slug,
    companySlug,
    companyName: companySlug,
    name: slug,
    family: "test",
    apiId: slug,
    tier: "General",
    modalitiesIn: ["text"],
    modalitiesOut: ["text"],
    contextTokens: 128_000,
    maxOutputTokens: 8_192,
    openWeights: false,
    license: null,
    parameterCountB: null,
    releasedAt: "2026-11-21",
    bestFor: "General",
    description: "Test model",
    inputPerMtok: 1,
    outputPerMtok: 2,
    cachedInputPerMtok: null,
    intelligenceIndex: null,
    intelligenceIndexName: null,
    intelligenceIndexDate: null,
    priceSourceUrl: "https://checkmodels.dev",
    priceCheckedAt: "2026-11-21",
    providerDocsUrl: "https://checkmodels.dev",
    cardBg: "#f4f1ea",
    cardSpine: "#141414",
    cardInk: "#141414",
    baseTiltDeg: 0,
    scores: [],
    ...extra,
  };
}

function buildDataset(companyCount: number, modelsPerCompany: number): ModelItem[] {
  const out: ModelItem[] = [];
  for (let c = 0; c < companyCount; c++) {
    const companySlug = `lab-${c + 1}`;
    for (let m = 0; m < modelsPerCompany; m++) {
      out.push(makeModel(`${companySlug}-model-${m + 1}`, companySlug));
    }
  }
  return out;
}

describe("pickOrbitModels", () => {
  it("always returns 12 unique models when 12 or more eligible models exist", () => {
    const models = buildDataset(15, 3);
    const picked = pickOrbitModels(models, { count: 12, rng: createMulberry32(42) });

    expect(picked).toHaveLength(12);
    expect(new Set(picked.map((m) => m.slug)).size).toBe(12);
  });

  it("picks one company per card when there are 12 or more companies", () => {
    const models = buildDataset(15, 4);
    const picked = pickOrbitModels(models, { count: 12, rng: createMulberry32(99) });

    expect(picked).toHaveLength(12);
    expect(new Set(picked.map((m) => m.companySlug)).size).toBe(12);
  });

  it("handles fewer than 12 companies with at most 2 per company and fewer than 12 models without crashing", () => {
    const eightCompanies = buildDataset(8, 3);
    const pickedFromEight = pickOrbitModels(eightCompanies, {
      count: 12,
      rng: createMulberry32(7),
    });
    expect(pickedFromEight).toHaveLength(12);
    const counts = new Map<string, number>();
    for (const m of pickedFromEight) {
      counts.set(m.companySlug, (counts.get(m.companySlug) ?? 0) + 1);
    }
    for (const c of counts.values()) {
      expect(c).toBeLessThanOrEqual(2);
    }

    const tiny = buildDataset(3, 2);
    const pickedTiny = pickOrbitModels(tiny, { count: 12, rng: createMulberry32(7) });
    expect(pickedTiny).toHaveLength(6);
    expect(new Set(pickedTiny.map((m) => m.slug)).size).toBe(6);
  });

  it("is deterministic with a seeded rng", () => {
    const models = buildDataset(15, 3);
    const a = pickOrbitModels(models, { count: 12, rng: createMulberry32(1234) }).map(
      (m) => m.slug,
    );
    const b = pickOrbitModels(models, { count: 12, rng: createMulberry32(1234) }).map(
      (m) => m.slug,
    );
    expect(a).toEqual(b);
  });

  it("excludes pending/staged, legacy, and non-text-output models", () => {
    const models = [
      ...buildDataset(12, 1),
      makeModel("staged-model", "lab-13", { status: "pending" }),
      makeModel("legacy-model", "lab-13", { status: "legacy" }),
      makeModel("image-only-model", "lab-14", { modalitiesOut: ["image"] }),
    ];
    const picked = pickOrbitModels(models, { count: 12, rng: createMulberry32(55) });
    const slugs = picked.map((m) => m.slug);
    expect(slugs).not.toContain("staged-model");
    expect(slugs).not.toContain("legacy-model");
    expect(slugs).not.toContain("image-only-model");
  });

  it("distributes companies roughly evenly over 2,000 runs and never omits any company", () => {
    const models = buildDataset(15, 2);
    const rng = createMulberry32(2026);
    const companyCounts = new Map<string, number>();

    for (let run = 0; run < 2000; run++) {
      const picked = pickOrbitModels(models, { count: 12, rng });
      expect(picked).toHaveLength(12);
      for (const m of picked) {
        companyCounts.set(m.companySlug, (companyCounts.get(m.companySlug) ?? 0) + 1);
      }
    }

    // Expected appearances per company = 2000 * 12 / 15 = 1600
    expect(companyCounts.size).toBe(15);
    for (const count of companyCounts.values()) {
      expect(count).toBeGreaterThan(1400);
      expect(count).toBeLessThan(1800);
    }
  });

  it("avoids repeating excluded models when alternatives exist", () => {
    const models = buildDataset(15, 3);
    const first = pickOrbitModels(models, { count: 12, rng: createMulberry32(11) }).map(
      (m) => m.slug,
    );
    const second = pickOrbitModels(models, {
      count: 12,
      rng: createMulberry32(22),
      exclude: first,
    }).map((m) => m.slug);

    const overlap = second.filter((s) => first.includes(s));
    expect(overlap).toHaveLength(0);
  });
});
