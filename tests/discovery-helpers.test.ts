import { describe, expect, it } from "vitest";
import { MODELS } from "@/lib/data/models";
import { parseQuery } from "@/lib/query";
import { filterAndSortModels } from "@/lib/query/filter-models";
import { getSubpageNavItems } from "@/lib/navigation";
import { explainModelPick, recommendModels } from "@/lib/use-picker";

describe("Enhanced SearchBox query shortcuts", () => {
  it("parses 'vision under $2'", () => {
    const q = parseQuery("vision under $2");
    expect(q.modality).toBe("image");
    expect(q.maxOutputPrice).toBe(2);
    expect(q.textTerms).toBe("");
  });

  it("parses 'open weights 128k'", () => {
    const q = parseQuery("open weights 128k");
    expect(q.openWeights).toBe(true);
    expect(q.minContextTokens).toBe(128_000);
    expect(q.textTerms).toBe("");
  });

  it("parses 'cheapest reasoning' and 'api only'", () => {
    const q1 = parseQuery("cheapest reasoning");
    expect(q1.sortBy).toBe("cheapest");
    expect(q1.capability).toBe("reasoning");
    expect(q1.activeDescriptions).toContain("Reasoning");
    expect(q1.activeDescriptions).toContain("Sort: Cheapest");

    const q2 = parseQuery("api only");
    expect(q2.openWeights).toBe(false);
  });
});

describe("recommendModels 3-question picker", () => {
  it("filters by open weights and budget under $5 and returns top 3", () => {
    const picks = recommendModels(MODELS, {
      task: "coding",
      privacy: "open",
      budget: "under-5",
    });
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.length).toBeLessThanOrEqual(3);
    for (const p of picks) {
      expect(p.openWeights).toBe(true);
      expect(p.outputPerMtok).not.toBeNull();
      expect(p.outputPerMtok!).toBeLessThanOrEqual(5);
    }
  });
});

describe("getSubpageNavItems", () => {
  it("hides Benchmarks, Compare, and Changelog on glossary and use-case picker pages", () => {
    for (const path of ["/glossary", "/use/coding-agents", "/use/long-context"]) {
      const labels = getSubpageNavItems(path).map((item) => item.label);
      expect(labels).toEqual(["Model Picker", "Glossary"]);
    }
  });

  it("keeps Benchmarks, Compare, and Changelog on model and other subpages", () => {
    for (const path of ["/m/claude-sonnet-4", "/benchmarks", "/compare", "/changelog"]) {
      const labels = getSubpageNavItems(path).map((item) => item.label);
      expect(labels).toEqual(["Benchmarks", "Compare", "Changelog"]);
    }
  });
});

describe("explainModelPick", () => {
  it("returns a concise plain-language summary using real model fields", () => {
    const sample = MODELS[0]!;
    const reason = explainModelPick(sample, {
      task: "coding",
      privacy: "any",
      budget: "any",
    });
    expect(reason.length).toBeGreaterThan(5);
  });
});

describe("filterAndSortModels shared engine", () => {
  it("filters by query shortcuts and respects allowAaMetrics=false", () => {
    const cheapOpen = filterAndSortModels(MODELS, {
      rawQuery: "open weights 128k",
      allowAaMetrics: false,
    });
    expect(cheapOpen.length).toBeGreaterThan(0);
    for (const m of cheapOpen) {
      expect(m.openWeights).toBe(true);
      expect(m.contextTokens).toBeGreaterThanOrEqual(128_000);
    }
  });
});
