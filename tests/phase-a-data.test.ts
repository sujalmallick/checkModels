import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPublicModelsPayload } from "@/lib/api/models-payload";
import { normalizeSeedDataset } from "@/scripts/seed";

describe("Part A: Seed completeness & truthful public JSON", () => {
  it("normalizes all 13 companies and 34 models from seed-models.json including Kimi, GLM, MiniMax, MAI, and Amazon Ergo", () => {
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), "seed-models.json"), "utf8"));
    const dataset = normalizeSeedDataset(raw);

    expect(dataset.companies).toHaveLength(13);
    expect(dataset.models).toHaveLength(34);

    const companySlugs = dataset.companies.map((c) => c.slug);
    expect(companySlugs).toEqual(
      expect.arrayContaining([
        "anthropic",
        "openai",
        "google",
        "xai",
        "meta",
        "deepseek",
        "mistral",
        "qwen",
        "moonshot",
        "z-ai",
        "minimax",
        "microsoft",
        "amazon",
      ]),
    );

    const modelNames = dataset.models.map((m) => m.name);
    expect(modelNames.some((n) => /kimi k3\.1 pro/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /glm-5\.3/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /amazon ergo 1\.0/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /minimax-m3/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /mai thinking 1/i.test(n))).toBe(true);
  });

  it("strips Artificial Analysis-derived scores from public JSON payload", () => {
    const payload = buildPublicModelsPayload({
      companies: [
        {
          slug: "moonshot",
          name: "Moonshot",
          website: "https://platform.moonshot.ai",
          blurb: "Kimi models",
          guide: "",
          accentColor: "#141414",
          surfaceBg: "#f4f1ea",
          surfaceInk: "#141414",
          sortOrder: 8,
        },
      ],
      models: [
        {
          slug: "kimi-k3-1-pro",
          companySlug: "moonshot",
          companyName: "Moonshot",
          name: "Kimi K3.1 Pro",
          family: "Kimi",
          apiId: "kimi-k3.1-pro",
          tier: "Seed",
          modalitiesIn: ["text"],
          modalitiesOut: ["text"],
          contextTokens: 256_000,
          maxOutputTokens: null,
          openWeights: false,
          license: null,
          parameterCountB: null,
          releasedAt: "2026-11-21",
          bestFor: "Long context reasoning",
          description: "Long context reasoning",
          inputPerMtok: 1.5,
          outputPerMtok: 6,
          cachedInputPerMtok: null,
          intelligenceIndex: 60,
          intelligenceIndexName: "Artificial Analysis Intelligence Index",
          intelligenceIndexDate: "2026-11-21",
          priceSourceUrl: "https://platform.moonshot.ai",
          priceCheckedAt: "2026-11-21",
          providerDocsUrl: "https://platform.moonshot.ai",
          cardBg: "#f4f1ea",
          cardSpine: "#141414",
          cardInk: "#141414",
          baseTiltDeg: 0,
          scores: [
            {
              benchmarkSlug: "aa-intelligence-index",
              benchmarkName: "Artificial Analysis Intelligence Index",
              publisher: "Artificial Analysis",
              kind: "independent",
              valueText: "60",
              valueNum: 60,
              unit: "pts",
              measuredAt: "2026-11-21",
              sourceUrl: "https://artificialanalysis.ai/",
              glossaryNote: "",
            },
            {
              benchmarkSlug: "swe-bench-verified",
              benchmarkName: "SWE-bench Verified",
              publisher: "Princeton NLP",
              kind: "independent",
              valueText: "72%",
              valueNum: 72,
              unit: "%",
              measuredAt: "2026-11-21",
              sourceUrl: "https://www.swebench.com/",
              glossaryNote: "",
            },
          ],
        },
      ],
    });

    expect(payload.models[0]?.scores).toHaveLength(1);
    expect(payload.models[0]?.scores[0]?.benchmarkSlug).toBe("swe-bench-verified");
  });
});
