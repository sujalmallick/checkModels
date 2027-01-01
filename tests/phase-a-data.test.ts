import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildPublicModelsPayload } from "@/lib/api/models-payload";
import { LAST_UPDATED_LABEL } from "@/lib/data/models";
import { getLastUpdatedLabel, resolvePriceCheckedAt } from "@/lib/data/repository";
import { normalizeSeedDataset } from "@/scripts/seed";

describe("Part A: Seed completeness & truthful public JSON", () => {
  it("normalizes all 18 companies and 40 models from seed-models.json including Grok 5, Kimi, GLM, MiniMax, MAI, Amazon Ergo, and the 5 new open-weight labs", () => {
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), "seed-models.json"), "utf8"));
    const dataset = normalizeSeedDataset(raw);

    expect(dataset.companies).toHaveLength(18);
    expect(dataset.models).toHaveLength(40);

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
        "reflection",
        "openbmb",
        "inclusionai",
        "ai2",
        "swiss-ai",
      ]),
    );

    const modelNames = dataset.models.map((m) => m.name);
    expect(modelNames.some((n) => /kimi k3\.1 pro/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /glm-5\.3/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /amazon ergo 1\.0/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /minimax-m3/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /mai thinking 1/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /beam 1\.0/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /minicpm-o 5\.5/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /llada3\.0-live/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /olmo 3/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /apertus/i.test(n))).toBe(true);
    expect(modelNames.some((n) => /grok 5/i.test(n))).toBe(true);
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

  it("derives dynamic updatedLabel from explicit label or newest priceCheckedAt across baseModels", () => {
    const baseModel = {
      slug: "claude-sonnet-4",
      companySlug: "anthropic" as const,
      companyName: "Anthropic",
      name: "Claude Sonnet 4",
      family: "Claude",
      apiId: "claude-sonnet-4-20250514",
      tier: "General",
      status: "active",
      modalitiesIn: ["text"],
      modalitiesOut: ["text"],
      contextTokens: 200_000,
      maxOutputTokens: 64_000,
      openWeights: false,
      license: null,
      parameterCountB: null,
      releasedAt: "2025-05-22",
      bestFor: "Coding",
      description: "Coding",
      inputPerMtok: 3,
      outputPerMtok: 15,
      cachedInputPerMtok: null,
      intelligenceIndex: null,
      intelligenceIndexName: null,
      intelligenceIndexDate: null,
      priceSourceUrl: "https://www.anthropic.com",
      priceCheckedAt: "2026-12-20",
      providerDocsUrl: "https://www.anthropic.com",
      cardBg: "#f2e6dc",
      cardSpine: "#d97757",
      cardInk: "#141414",
      baseTiltDeg: 0,
      scores: [],
    };
    const company = {
      slug: "anthropic" as const,
      name: "Anthropic",
      website: "https://www.anthropic.com",
      blurb: "Claude",
      guide: "",
      accentColor: "#d97757",
      surfaceBg: "#f2e6dc",
      surfaceInk: "#141414",
      sortOrder: 1,
    };

    const explicitPayload = buildPublicModelsPayload({
      companies: [company],
      models: [baseModel],
      updatedLabel: "Updated 2026-12-23",
    });
    expect(explicitPayload.updatedLabel).toBe("Updated 2026-12-23");

    const derivedFromBasePayload = buildPublicModelsPayload({
      companies: [company],
      models: [
        baseModel,
        {
          ...baseModel,
          slug: "gpt-4-1",
          companySlug: "openai",
          companyName: "OpenAI",
          priceCheckedAt: "2026-12-22",
        },
      ],
      company: "anthropic",
    });
    expect(derivedFromBasePayload.count).toBe(1);
    expect(derivedFromBasePayload.updatedLabel).toBe("Updated 2026-12-22");

    const fallbackPayload = buildPublicModelsPayload({
      companies: [company],
      models: [{ ...baseModel, priceCheckedAt: null }],
    });
    expect(fallbackPayload.updatedLabel).toBe(LAST_UPDATED_LABEL);
  });

  it("resolves priceCheckedAt for OpenRouter and verified prices while keeping unverified seed prices null", () => {
    const effectiveFrom = new Date("2026-12-22T10:30:00Z");

    expect(
      resolvePriceCheckedAt(
        {
          effectiveFrom,
          notes: "verified: openrouter-sync",
          sourceUrl: "https://www.anthropic.com",
          sourcePublisher: "Anthropic",
        },
        { priceCheckedAt: null },
      ),
    ).toBe("2026-12-22");

    expect(
      resolvePriceCheckedAt(
        {
          effectiveFrom,
          notes: null,
          sourceUrl: "https://openrouter.ai/api/v1/models",
          sourcePublisher: "OpenRouter",
        },
        { priceCheckedAt: null },
      ),
    ).toBe("2026-12-22");

    expect(
      resolvePriceCheckedAt(
        {
          effectiveFrom,
          notes: null,
          sourceUrl: "https://www.anthropic.com",
          sourcePublisher: "Anthropic",
        },
        undefined,
      ),
    ).toBe("2026-12-22");

    expect(
      resolvePriceCheckedAt(
        {
          effectiveFrom,
          notes: null,
          sourceUrl: "https://www.anthropic.com",
          sourcePublisher: "Anthropic",
        },
        { priceCheckedAt: null },
      ),
    ).toBeNull();
  });

  it("filters preferred scores ordered by newest measuredAt and caches getLastUpdatedLabel", async () => {
    const prevUrl = process.env.DATABASE_URL;
    expect(await getLastUpdatedLabel()).toBe("Static catalog");

    vi.resetModules();
    const freshDbModule = await import("@/lib/db");
    const freshRepoModule = await import("@/lib/data/repository");

    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/testdb";
    const scoreWhereCalls: unknown[] = [];
    const scoreOrderByCalls: unknown[] = [];

    const mockDb = {
      select: vi.fn((fields?: Record<string, unknown>) => {
        // 1. fetchLastUpdatedLabelFromDb queries (sync_runs first, then prices)
        if (fields && "finishedAt" in fields) {
          return {
            from: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: async () => [{ finishedAt: new Date("2026-12-23T00:00:00Z") }],
                }),
              }),
            }),
          };
        }
        if (fields && "effectiveFrom" in fields && !("modelId" in fields)) {
          return {
            from: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: async () => [
                    {
                      lastCheckedAt: new Date("2026-12-23T00:00:00Z"),
                      effectiveFrom: new Date("2026-12-23T00:00:00Z"),
                    },
                  ],
                }),
              }),
            }),
          };
        }
        // 2. activePrices query
        if (fields && "inputPerMtok" in fields) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => {
                  const rows = [
                    {
                      modelId: 1,
                      inputPerMtok: "3",
                      outputPerMtok: "15",
                      cachedInputPerMtok: null,
                      effectiveFrom: new Date("2026-12-20T00:00:00Z"),
                      notes: null,
                      sourceUrl: "https://www.anthropic.com",
                      sourcePublisher: "Anthropic",
                    },
                    {
                      modelId: 2,
                      inputPerMtok: "2",
                      outputPerMtok: "8",
                      cachedInputPerMtok: null,
                      effectiveFrom: new Date("2026-12-23T00:00:00Z"),
                      notes: "verified: openrouter-sync",
                      sourceUrl: "https://openrouter.ai/models",
                      sourcePublisher: "OpenRouter",
                    },
                  ];
                  return Object.assign(Promise.resolve(rows), {
                    orderBy: async () => rows,
                  });
                },
              }),
            }),
          };
        }
        // 3. scores query
        if (fields && "benchmarkSlug" in fields) {
          return {
            from: () => ({
              innerJoin: () => ({
                innerJoin: () => ({
                  where: (cond: unknown) => {
                    scoreWhereCalls.push(cond);
                    return {
                      orderBy: async (...args: unknown[]) => {
                        scoreOrderByCalls.push(args);
                        return [
                          {
                            modelId: 2,
                            benchmarkSlug: "aa-intelligence-index",
                            benchmarkName: "Artificial Analysis Intelligence Index",
                            publisher: "Artificial Analysis",
                            kind: "independent",
                            valueText: "72",
                            valueNum: "72",
                            unit: "pts",
                            measuredAt: new Date("2026-12-23T00:00:00Z"),
                            sourceUrl: "https://artificialanalysis.ai/",
                            description: "",
                          },
                          {
                            modelId: 2,
                            benchmarkSlug: "aa-intelligence-index",
                            benchmarkName: "Artificial Analysis Intelligence Index",
                            publisher: "Artificial Analysis",
                            kind: "independent",
                            valueText: "68",
                            valueNum: "68",
                            unit: "pts",
                            measuredAt: new Date("2026-12-01T00:00:00Z"),
                            sourceUrl: "https://artificialanalysis.ai/",
                            description: "",
                          },
                        ];
                      },
                    };
                  },
                }),
              }),
            }),
          };
        }
        // 4. models or companies query
        return {
          from: (table: unknown) => {
            const isCompanies = table && typeof table === "object" && "sortOrder" in table;
            if (isCompanies) {
              return Promise.resolve([
                {
                  id: 1,
                  slug: "anthropic",
                  name: "Anthropic",
                  website: "https://www.anthropic.com",
                  blurb: "Claude",
                  sortOrder: 1,
                },
                {
                  id: 2,
                  slug: "openai",
                  name: "OpenAI",
                  website: "https://openai.com",
                  blurb: "GPT",
                  sortOrder: 2,
                },
              ]);
            }
            return {
              orderBy: async () => [
                {
                  id: 1,
                  companyId: 1,
                  slug: "claude-sonnet-4",
                  name: "Claude Sonnet 4",
                  family: "Claude",
                  apiId: "claude-sonnet-4-20250514",
                  tier: "General",
                  modalitiesIn: ["text"],
                  modalitiesOut: ["text"],
                  contextTokens: 200_000,
                  maxOutputTokens: 64_000,
                  openWeights: false,
                  license: null,
                  releasedAt: new Date("2025-05-22T00:00:00Z"),
                  status: "active",
                  bestFor: "Coding",
                  description: "Coding",
                },
                {
                  id: 2,
                  companyId: 2,
                  slug: "gpt-4-1",
                  name: "GPT-4.1",
                  family: "GPT",
                  apiId: "gpt-4.1",
                  tier: "General",
                  modalitiesIn: ["text"],
                  modalitiesOut: ["text"],
                  contextTokens: 1_000_000,
                  maxOutputTokens: 32_768,
                  openWeights: false,
                  license: null,
                  releasedAt: new Date("2025-04-14T00:00:00Z"),
                  status: "active",
                  bestFor: "Coding",
                  description: "Coding",
                },
              ],
            };
          },
        };
      }),
    };

    const spy = vi.spyOn(freshDbModule, "createDbClient").mockReturnValue({
      db: mockDb as unknown as import("@/lib/db").DbClient,
      client: { end: async () => {} } as unknown as ReturnType<
        typeof freshDbModule.createDbClient
      >["client"],
    });

    try {
      const label = await freshRepoModule.getLastUpdatedLabel();
      expect(label).toBe("Updated 2026-12-23");

      const loadedModels = await freshRepoModule.getModels();
      const unverifiedSeed = loadedModels.find((m) => m.slug === "claude-sonnet-4");
      const verifiedOpenRouter = loadedModels.find((m) => m.slug === "gpt-4-1");

      expect(unverifiedSeed?.priceCheckedAt).toBeNull();
      expect(verifiedOpenRouter?.priceCheckedAt).toBe("2026-12-23");
      expect(verifiedOpenRouter?.intelligenceIndex).toBe(72);
      expect(verifiedOpenRouter?.intelligenceIndexDate).toBe("2026-12-23");
      expect(scoreWhereCalls).toHaveLength(1);
      expect(scoreOrderByCalls[0]).toHaveLength(2);
    } finally {
      spy.mockRestore();
      if (prevUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prevUrl;
      }
      vi.resetModules();
    }
  });
});
