import { describe, expect, it } from "vitest";
import { seedDatasetSchema } from "@/lib/validation/seed";

const validSource = {
  url: "https://example.com/pricing",
  publisher: "Example AI",
  title: "Pricing Docs",
  fetchedAt: "2026-12-11T00:00:00Z",
};

describe("seedDatasetSchema", () => {
  it("preserves null for unknown fields instead of coercing to zero or empty strings", () => {
    const payload = {
      companies: [
        {
          slug: "example-ai",
          name: "Example AI",
          website: null,
          blurb: null,
          sortOrder: 1,
        },
      ],
      benchmarks: [
        {
          slug: "gpqa-diamond",
          name: "GPQA Diamond",
          publisher: "Independent",
          kind: "independent" as const,
          url: null,
          description: null,
        },
      ],
      models: [
        {
          companySlug: "example-ai",
          slug: "example-1",
          name: "Example 1",
          family: null,
          apiId: null,
          tier: null,
          modalitiesIn: ["text"],
          modalitiesOut: ["text"],
          contextTokens: null,
          maxOutputTokens: null,
          openWeights: false,
          license: null,
          releasedAt: null,
          status: null,
          bestFor: null,
          description: null,
          prices: [
            {
              inputPerMtok: 2.5,
              outputPerMtok: null,
              cachedInputPerMtok: null,
              batchDiscountPct: null,
              notes: "Seed note — flagged for review",
              effectiveFrom: "2026-12-01T00:00:00Z",
              effectiveTo: null,
              source: validSource,
            },
          ],
          scores: [
            {
              benchmarkSlug: "gpqa-diamond",
              valueText: "78.2%",
              valueNum: 78.2,
              unit: "%",
              harness: null,
              measuredAt: "2026-12-01T00:00:00Z",
              source: validSource,
            },
          ],
        },
      ],
    };

    const parsed = seedDatasetSchema.parse(payload);
    const model = parsed.models[0];
    expect(model).toBeDefined();
    expect(model?.contextTokens).toBeNull();
    expect(model?.maxOutputTokens).toBeNull();
    expect(model?.prices[0]?.outputPerMtok).toBeNull();
    expect(model?.prices[0]?.inputPerMtok).toBe(2.5);
    expect(model?.scores[0]?.harness).toBeNull();
  });

  it("rejects prices missing source metadata", () => {
    const badPayload = {
      companies: [{ slug: "a", name: "A" }],
      models: [
        {
          companySlug: "a",
          slug: "m1",
          name: "M1",
          prices: [
            {
              inputPerMtok: 1,
              outputPerMtok: 2,
              effectiveFrom: "2026-12-01T00:00:00Z",
            },
          ],
        },
      ],
    };

    expect(() => seedDatasetSchema.parse(badPayload)).toThrow();
  });

  it("rejects negative prices and scores without values", () => {
    const negativePrice = {
      companies: [{ slug: "a", name: "A" }],
      models: [
        {
          companySlug: "a",
          slug: "m1",
          name: "M1",
          prices: [
            {
              inputPerMtok: -1,
              outputPerMtok: 2,
              effectiveFrom: "2026-12-01T00:00:00Z",
              source: validSource,
            },
          ],
        },
      ],
    };
    expect(() => seedDatasetSchema.parse(negativePrice)).toThrow();

    const emptyScore = {
      companies: [{ slug: "a", name: "A" }],
      benchmarks: [{ slug: "b", name: "B", publisher: "P", kind: "lab" }],
      models: [
        {
          companySlug: "a",
          slug: "m1",
          name: "M1",
          scores: [
            {
              benchmarkSlug: "b",
              valueText: null,
              valueNum: null,
              measuredAt: "2026-12-01T00:00:00Z",
              source: validSource,
            },
          ],
        },
      ],
    };
    expect(() => seedDatasetSchema.parse(emptyScore)).toThrow();
  });
});
