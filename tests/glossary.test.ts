import { describe, expect, it } from "vitest";
import {
  filterGlossaryTerms,
  GLOSSARY_BY_CATEGORY,
  GLOSSARY_BY_ID,
  GLOSSARY_CATEGORIES,
  GLOSSARY_TERMS,
  getGlossaryCategoryLabel,
} from "@/lib/glossary";

const EXISTING_TERM_HINT_IDS = [
  "tokens",
  "input-vs-output-price",
  "price-per-1m-tokens",
  "blended-price",
  "context-window",
  "tokens-per-second",
  "ttft",
  "open-weights",
  "reasoning-model",
  "multimodal",
  "quantization",
  "intelligence-index",
  "benchmark",
  "lab-vs-independent-score",
  "frontier-model",
  "value-frontier",
];

describe("glossary data integrity", () => {
  it("contains unique non-empty term IDs and preserves all TermHint IDs", () => {
    const ids = GLOSSARY_TERMS.map((t) => t.id);
    expect(ids.length).toBeGreaterThanOrEqual(30);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9-]+$/);
    }
    for (const requiredId of EXISTING_TERM_HINT_IDS) {
      expect(GLOSSARY_BY_ID.has(requiredId)).toBe(true);
    }
  });

  it("maps every term to a valid category and valid non-self related links", () => {
    const validCategories = new Set(GLOSSARY_CATEGORIES.map((c) => c.id));
    for (const term of GLOSSARY_TERMS) {
      expect(validCategories.has(term.category)).toBe(true);
      expect(term.term.trim().length).toBeGreaterThan(0);
      expect(term.short.trim().length).toBeGreaterThan(0);
      expect(term.detail.trim().length).toBeGreaterThan(0);
      expect(term.example.trim().length).toBeGreaterThan(0);
      for (const relId of term.related ?? []) {
        expect(relId).not.toBe(term.id);
        expect(GLOSSARY_BY_ID.has(relId)).toBe(true);
      }
    }
  });

  it("keeps pre-grouped category maps and labels in sync", () => {
    let total = 0;
    for (const cat of GLOSSARY_CATEGORIES) {
      const grouped = GLOSSARY_BY_CATEGORY.get(cat.id) ?? [];
      expect(grouped.length).toBeGreaterThan(0);
      expect(getGlossaryCategoryLabel(cat.id)).toBe(cat.title);
      total += grouped.length;
    }
    expect(total).toBe(GLOSSARY_TERMS.length);
  });
});

describe("filterGlossaryTerms", () => {
  it("returns all terms when query is blank and category is all", () => {
    expect(filterGlossaryTerms(GLOSSARY_TERMS, "   ", "all")).toHaveLength(GLOSSARY_TERMS.length);
  });

  it("filters by category", () => {
    const building = filterGlossaryTerms(GLOSSARY_TERMS, "", "building");
    expect(building.length).toBeGreaterThan(0);
    expect(building.every((t) => t.category === "building")).toBe(true);
  });

  it("matches case-insensitively across term, short, detail, and example", () => {
    const byTerm = filterGlossaryTerms(GLOSSARY_TERMS, "MOE", "all");
    expect(byTerm.some((t) => t.id === "moe")).toBe(true);

    const byExample = filterGlossaryTerms(GLOSSARY_TERMS, "json.parse", "all");
    expect(byExample.some((t) => t.id === "structured-outputs")).toBe(true);

    const combined = filterGlossaryTerms(GLOSSARY_TERMS, "cache", "pricing");
    expect(combined.some((t) => t.id === "prompt-caching")).toBe(true);
    expect(combined.every((t) => t.category === "pricing")).toBe(true);
  });

  it("returns empty array when nothing matches", () => {
    expect(filterGlossaryTerms(GLOSSARY_TERMS, "zzzz-no-such-term", "all")).toEqual([]);
  });
});
