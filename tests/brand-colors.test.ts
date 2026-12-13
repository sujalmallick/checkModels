import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BRAND_PALETTES,
  contrastRatio,
  deltaE76,
  generateBrandPalette,
  getCompanyPalette,
} from "@/lib/brand";
import { pickOrbitModels } from "@/lib/orbit";
import type { ModelItem } from "@/lib/data/types";

const MIN_DELTA_E = 12;

describe("Company brand colors & contrast", () => {
  it("gives every seed company a palette and keeps all cardBg/cardInk pairs >= 4.5:1 WCAG contrast", () => {
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), "seed-models.json"), "utf8")) as {
      companies: Array<{ slug: string }>;
    };

    for (const c of raw.companies) {
      const palette = getCompanyPalette(c.slug);
      expect(palette.cardBg).toMatch(/^#[0-9a-f]{6}$/i);
      expect(palette.cardSpine).toMatch(/^#[0-9a-f]{6}$/i);
      expect(palette.cardInk).toMatch(/^#[0-9a-f]{6}$/i);
      expect(contrastRatio(palette.cardBg, palette.cardInk)).toBeGreaterThanOrEqual(4.5);
    }

    for (const [slug, palette] of Object.entries(BRAND_PALETTES)) {
      expect(
        contrastRatio(palette.cardBg, palette.cardInk),
        `Contrast failed for ${slug}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it(`keeps every pair of companies perceptually distinct (CIE76 Delta E >= ${MIN_DELTA_E})`, () => {
    const entries = Object.entries(BRAND_PALETTES);
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const [slugA, palA] = entries[i]!;
        const [slugB, palB] = entries[j]!;
        const dist = deltaE76(palA.cardBg, palB.cardBg);
        expect(
          dist,
          `Delta E too close between ${slugA} and ${slugB}: ${dist.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(MIN_DELTA_E);
      }
    }
  });

  it("generates deterministic, high-contrast colors for unknown company slugs", () => {
    const a1 = generateBrandPalette("acme-labs");
    const a2 = generateBrandPalette("acme-labs");
    const b = generateBrandPalette("nova-research");

    expect(a1).toEqual(a2);
    expect(a1.cardBg).not.toBe(b.cardBg);
    expect(contrastRatio(a1.cardBg, a1.cardInk)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(b.cardBg, b.cardInk)).toBeGreaterThanOrEqual(4.5);
  });

  it("Orbit still shows exactly 12 cards across all branded companies", () => {
    const slugs = Object.keys(BRAND_PALETTES);
    const models: ModelItem[] = slugs.map((companySlug, idx) => ({
      slug: `${companySlug}-flagship`,
      companySlug,
      companyName: companySlug,
      name: `${companySlug} Flagship`,
      family: "flagship",
      apiId: `${companySlug}-flagship`,
      tier: "Flagship",
      modalitiesIn: ["text"],
      modalitiesOut: ["text"],
      contextTokens: 128_000,
      maxOutputTokens: 8192,
      openWeights: false,
      license: null,
      parameterCountB: null,
      releasedAt: "2026-11-21",
      bestFor: "General",
      description: "Test",
      inputPerMtok: 1,
      outputPerMtok: 2,
      cachedInputPerMtok: null,
      intelligenceIndex: 55 + idx,
      intelligenceIndexName: "Artificial Analysis Intelligence Index",
      intelligenceIndexDate: "2026-11-21",
      priceSourceUrl: "https://checkmodels.dev",
      priceCheckedAt: "2026-11-21",
      providerDocsUrl: "https://checkmodels.dev",
      cardBg: getCompanyPalette(companySlug).cardBg,
      cardSpine: getCompanyPalette(companySlug).cardSpine,
      cardInk: getCompanyPalette(companySlug).cardInk,
      baseTiltDeg: 0,
      scores: [],
    }));

    const picked = pickOrbitModels(models, { count: 12 });
    expect(picked).toHaveLength(12);
    expect(new Set(picked.map((m) => m.companySlug)).size).toBe(12);
  });
});
