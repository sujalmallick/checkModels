import { describe, expect, it } from "vitest";
import type { ModelItem } from "@/lib/data/types";
import { extractModelVersionScore, pickOrbitModels } from "@/lib/orbit";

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

  it("extracts generation version scores and ignores synthetic suffixes and parameter sizes", () => {
    expect(extractModelVersionScore("Gemini 4 Hydrogen")).toBe(4);
    expect(extractModelVersionScore("Gemini 3.1 Flash-Lite")).toBe(3.1);
    expect(extractModelVersionScore("GPT-6.3 Astra")).toBe(6.3);
    expect(extractModelVersionScore("Claude Opus 5.5")).toBe(5.5);
    expect(extractModelVersionScore("Qwen4-Max")).toBe(4);
    expect(extractModelVersionScore("DeepSeek V4.1")).toBe(4.1);
    expect(extractModelVersionScore("Grok 4.7")).toBe(4.7);
    expect(extractModelVersionScore("GLM-5.3")).toBe(5.3);
    expect(extractModelVersionScore("Qwen3 235B")).toBe(3);
    expect(extractModelVersionScore("Qwen 2.5 Coder 32B")).toBe(2.5);
    expect(extractModelVersionScore("model-1")).toBe(0);
    expect(extractModelVersionScore("lab-1-model-1")).toBe(0);
  });

  it("never picks older generations or >90-day-old releases when newer models exist for a lab", () => {
    const models: ModelItem[] = [
      makeModel("gemini-4-hydrogen", "google", {
        name: "Gemini 4 Hydrogen",
        releasedAt: "2026-11-21",
      }),
      makeModel("gemini-4-neon", "google", {
        name: "Gemini 4 Neon",
        releasedAt: "2026-11-21",
      }),
      makeModel("gemini-4-carbon", "google", {
        name: "Gemini 4 Carbon",
        releasedAt: "2026-11-21",
      }),
      makeModel("gemini-4-argon", "google", {
        name: "Gemini 4 Argon",
        releasedAt: "2026-11-21",
      }),
      makeModel("gemini-3-1-flash-lite", "google", {
        name: "Gemini 3.1 Flash-Lite",
        releasedAt: "2026-11-21",
      }),
      makeModel("gemini-2-5-flash", "google", {
        name: "Gemini 2.5 Flash",
        releasedAt: "2025-04-17",
      }),
      makeModel("gpt-6-3-astra", "openai", {
        name: "GPT-6.3 Astra",
        releasedAt: "2026-12-01",
      }),
      makeModel("gpt-4-1", "openai", {
        name: "GPT-4.1",
        releasedAt: "2025-04-14",
      }),
      makeModel("claude-opus-5-5", "anthropic", {
        name: "Claude Opus 5.5",
        releasedAt: "2026-12-01",
      }),
      makeModel("claude-sonnet-4", "anthropic", {
        name: "Claude Sonnet 4",
        releasedAt: "2025-05-22",
      }),
      ...buildDataset(10, 1),
    ];

    const rng = createMulberry32(777);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const picked = pickOrbitModels(models, { count: 12, rng });
      for (const m of picked) seen.add(m.slug);
    }

    expect(seen).not.toContain("gemini-2-5-flash");
    expect(seen).not.toContain("gemini-3-1-flash-lite");
    expect(seen).not.toContain("gpt-4-1");
    expect(seen).not.toContain("claude-sonnet-4");
    expect(seen).toContain("gpt-6-3-astra");
    expect(seen).toContain("claude-opus-5-5");
    expect(seen).toContain("gemini-4-hydrogen");
    expect(seen).toContain("gemini-4-neon");
  });

  it("excludes older models in the <12 companies fallback path and prefers dated over undated models", () => {
    const models: ModelItem[] = [
      makeModel("gemini-4-hydrogen", "google", {
        name: "Gemini 4 Hydrogen",
        releasedAt: "2026-11-21",
      }),
      makeModel("gemini-4-neon", "google", {
        name: "Gemini 4 Neon",
        releasedAt: "2026-11-21",
      }),
      makeModel("gemini-2-5-flash", "google", {
        name: "Gemini 2.5 Flash",
        releasedAt: "2025-04-17",
      }),
      makeModel("gpt-6-3-astra", "openai", {
        name: "GPT-6.3 Astra",
        releasedAt: "2026-12-01",
      }),
      makeModel("gpt-undated", "openai", {
        name: "GPT-9 Undated",
        releasedAt: "—",
      }),
      makeModel("gpt-4-1", "openai", {
        name: "GPT-4.1",
        releasedAt: "2025-04-14",
      }),
      ...buildDataset(4, 3),
    ];

    const rng = createMulberry32(314);
    for (let i = 0; i < 100; i++) {
      const picked = pickOrbitModels(models, { count: 12, rng });
      const slugs = picked.map((m) => m.slug);
      expect(slugs).not.toContain("gemini-2-5-flash");
      expect(slugs).not.toContain("gpt-4-1");
      expect(slugs).not.toContain("gpt-undated");
    }
  });

  it("retains ties at the 4th ranked item so Shuffle can rotate without repeats", () => {
    const models: ModelItem[] = [
      makeModel("gemini-4-hydrogen", "google", {
        name: "Gemini 4 Hydrogen",
        releasedAt: "2026-11-21",
      }),
      makeModel("gemini-4-neon", "google", { name: "Gemini 4 Neon", releasedAt: "2026-11-21" }),
      makeModel("gemini-4-carbon", "google", { name: "Gemini 4 Carbon", releasedAt: "2026-11-21" }),
      makeModel("gemini-4-argon", "google", { name: "Gemini 4 Argon", releasedAt: "2026-11-21" }),
      makeModel("gemini-4-xenon", "google", { name: "Gemini 4 Xenon", releasedAt: "2026-11-21" }),
      makeModel("gemini-3-1-flash-lite", "google", {
        name: "Gemini 3.1 Flash-Lite",
        releasedAt: "2026-11-21",
      }),
    ];

    const pickedSlugs: string[] = [];
    const rng = createMulberry32(999);
    for (let i = 0; i < 5; i++) {
      const picked = pickOrbitModels(models, { count: 1, rng, exclude: pickedSlugs });
      expect(picked).toHaveLength(1);
      pickedSlugs.push(picked[0]!.slug);
    }

    expect(new Set(pickedSlugs)).toEqual(
      new Set([
        "gemini-4-hydrogen",
        "gemini-4-neon",
        "gemini-4-carbon",
        "gemini-4-argon",
        "gemini-4-xenon",
      ]),
    );
  });
});
