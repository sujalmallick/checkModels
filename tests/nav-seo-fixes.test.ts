import { describe, expect, it } from "vitest";
import { MODELS } from "@/lib/data/models";
import type { ModelItem } from "@/lib/data/types";
import {
  CANONICAL_ROUTES,
  FOOTER_RESOURCE_LINKS,
  FOOTER_VIEW_LINKS,
  MODEL_TOOL_NAV_ITEMS,
  USE_CASE_NAV_LINKS,
} from "@/lib/navigation";
import { BENCHMARK_GUIDE, buildModelJsonLd, USE_CASE_PAGES } from "@/lib/seo";
import { explainModelPick, recommendModels } from "@/lib/use-picker";

function makeModel(overrides: Partial<ModelItem> & { slug: string; name: string }): ModelItem {
  return {
    ...MODELS[0]!,
    scores: [],
    status: "active",
    modalitiesOut: ["text"],
    ...overrides,
  };
}

describe("canonical navigation config", () => {
  it("exposes consistent labels across header pills and footer links", () => {
    expect(CANONICAL_ROUTES.list).toEqual({
      href: "/?view=list&company=all",
      label: "Model list",
    });
    expect(MODEL_TOOL_NAV_ITEMS.map((i) => i.label)).toEqual([
      "Compare",
      "Use cases",
      "Benchmarks",
      "Glossary",
      "Analytics",
    ]);
    expect(FOOTER_VIEW_LINKS.map((i) => i.label)).toEqual([
      "3D Orbit",
      "Model list",
      "Compare",
      "Analytics",
    ]);
    expect(FOOTER_RESOURCE_LINKS.map((i) => i.href)).toEqual([
      "/benchmarks",
      "/glossary",
      "/changelog",
      "/api/v1/models",
      "/rss.xml",
      "/privacy",
      "/terms",
    ]);
  });

  it("links all 4 /use/* pages matching USE_CASE_PAGES", () => {
    expect(USE_CASE_NAV_LINKS.map((l) => l.slug)).toEqual(USE_CASE_PAGES.map((p) => p.slug));
    for (const link of USE_CASE_NAV_LINKS) {
      expect(link.href).toBe(`/use/${link.slug}`);
    }
  });
});

describe("use-picker fixes", () => {
  it("privacy=api includes API-hosted open-weights models and excludes blank apiId", () => {
    const openApi = makeModel({
      slug: "open-api",
      name: "Open API",
      openWeights: true,
      apiId: "vendor/open-api",
      intelligenceIndex: 70,
    });
    const closedApi = makeModel({
      slug: "closed-api",
      name: "Closed API",
      openWeights: false,
      apiId: "vendor/closed-api",
      intelligenceIndex: 60,
    });
    const noApi = makeModel({
      slug: "local-only",
      name: "Local Only",
      openWeights: true,
      apiId: "   ",
      intelligenceIndex: 99,
    });

    const picks = recommendModels([openApi, closedApi, noApi], {
      task: "chat",
      privacy: "api",
      budget: "any",
    });

    expect(picks.map((m) => m.slug)).toEqual(["open-api", "closed-api"]);
    expect(explainModelPick(openApi, { task: "chat", privacy: "api", budget: "any" })).toContain(
      "API + open weights",
    );
  });

  it("filters budget by 3:1 blended cost instead of output price alone", () => {
    // 3:1 blended = (3*2 + 6)/4 = $3 <= $5 (even though output is $6)
    const blendedFits = makeModel({
      slug: "blended-fits",
      name: "Blended Fits",
      inputPerMtok: 2,
      outputPerMtok: 6,
      intelligenceIndex: 80,
    });
    // 3:1 blended = (3*4 + 10)/4 = $5.5 > $5
    const blendedTooHigh = makeModel({
      slug: "blended-high",
      name: "Blended High",
      inputPerMtok: 4,
      outputPerMtok: 10,
      intelligenceIndex: 95,
    });

    const picks = recommendModels([blendedFits, blendedTooHigh], {
      task: "chat",
      privacy: "any",
      budget: "under-5",
    });

    expect(picks.map((m) => m.slug)).toEqual(["blended-fits"]);
  });

  it("scores coding purely by numeric benchmark/index values without marketing regex bonuses", () => {
    const hypeModel = makeModel({
      slug: "hype-coder",
      name: "Agentic Coding Developer Pro",
      bestFor: "Coding agent SWE developer tool",
      description: "Best coding agentic developer SWE reasoning model",
      intelligenceIndex: 40,
      scores: [
        {
          benchmarkSlug: "swe-bench-verified",
          benchmarkName: "SWE-bench Verified",
          publisher: "Lab",
          kind: "lab",
          valueText: "30%",
          valueNum: 30,
          unit: "%",
          measuredAt: "2026-06-01",
          sourceUrl: "https://example.com",
          glossaryNote: "",
        },
      ],
    });
    const strongModel = makeModel({
      slug: "quiet-strong",
      name: "Quiet Model",
      bestFor: "General assistant",
      description: "Multipurpose model",
      intelligenceIndex: 60,
      scores: [
        {
          benchmarkSlug: "livebench-coding",
          benchmarkName: "LiveBench Coding",
          publisher: "LiveBench",
          kind: "independent",
          valueText: "78",
          valueNum: 78,
          unit: "pts",
          measuredAt: "2026-06-01",
          sourceUrl: "https://livebench.ai/",
          glossaryNote: "",
        },
      ],
    });

    const picks = recommendModels([hypeModel, strongModel], {
      task: "coding",
      privacy: "any",
      budget: "any",
    });

    expect(picks.map((m) => m.slug)).toEqual(["quiet-strong", "hype-coder"]);
  });
});

describe("SEO benchmark guide & model JSON-LD", () => {
  it("lists real live benchmark suites and drops empty gpqa-diamond", () => {
    const slugs = BENCHMARK_GUIDE.map((b) => b.slug);
    expect(slugs).not.toContain("gpqa-diamond");
    expect(slugs).toEqual([
      "livebench-overall",
      "livebench-coding",
      "livebench-agentic-coding",
      "aa-intelligence-index",
      "swe-bench-verified",
    ]);
  });

  it("clarifies variable token pricing in buildModelJsonLd offers", () => {
    const priced = MODELS.find((m) => m.inputPerMtok !== null && m.outputPerMtok !== null)!;
    const ld = buildModelJsonLd(priced) as {
      offers?: {
        price?: number;
        description?: string;
        priceSpecification?: { description?: string; referenceQuantity?: { value?: number } };
      };
    };

    expect(ld.offers?.price).toBeUndefined();
    expect(ld.offers?.description).toContain("Variable token-based pricing");
    expect(ld.offers?.description).toContain("3:1 blended");
    expect(ld.offers?.priceSpecification?.description).toContain(
      "input tokens are billed separately",
    );
    expect(ld.offers?.priceSpecification?.referenceQuantity?.value).toBe(1_000_000);
  });
});
