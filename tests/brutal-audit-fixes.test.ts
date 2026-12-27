import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";
import { COMPANIES, MODELS } from "@/lib/data/models";
import * as repo from "@/lib/data/repository";
import { isOpenRouterSourceUrl, slimModelsForClient } from "@/lib/model-display";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Brutal audit fixes & hygiene", () => {
  it("isOpenRouterSourceUrl checks parsed hostname instead of substring", () => {
    expect(isOpenRouterSourceUrl("https://openrouter.ai/api/v1/models")).toBe(true);
    expect(isOpenRouterSourceUrl("https://docs.openrouter.ai/models")).toBe(true);
    expect(isOpenRouterSourceUrl("https://evil.example/?ref=openrouter.ai")).toBe(false);
    expect(isOpenRouterSourceUrl("https://fakeopenrouter.ai/models")).toBe(false);
    expect(isOpenRouterSourceUrl("not-a-url")).toBe(false);
    expect(isOpenRouterSourceUrl(null)).toBe(false);
  });

  it("slimModelsForClient strips glossaryNote without mutating input", () => {
    const src = [
      {
        ...MODELS[0]!,
        scores: [
          {
            benchmarkSlug: "b",
            benchmarkName: "B",
            publisher: "P",
            kind: "independent" as const,
            valueText: "80",
            valueNum: 80,
            unit: "%",
            measuredAt: "2026-12-01",
            sourceUrl: "https://example.com",
            glossaryNote: "Long benchmark description",
          },
        ],
      },
    ];
    const slimmed = slimModelsForClient(src);
    expect(slimmed[0]?.scores[0]?.glossaryNote).toBe("");
    expect(src[0]?.scores[0]?.glossaryNote).toBe("Long benchmark description");
  });

  it("sitemap omits redirected legacy company slug alibaba-qwen", async () => {
    vi.spyOn(repo, "getCompanies").mockResolvedValue([
      ...COMPANIES,
      { ...COMPANIES[0]!, slug: "alibaba-qwen", name: "Alibaba Qwen" },
    ]);
    vi.spyOn(repo, "getModels").mockResolvedValue(MODELS);
    const entries = await sitemap();
    expect(entries.some((e) => e.url.endsWith("/c/alibaba-qwen"))).toBe(false);
  });
});
