import { describe, expect, it } from "vitest";
import type { ModelItem } from "@/lib/data/types";
import { findDropInAlternatives } from "@/lib/migration";

function makeModel(overrides: Partial<ModelItem> = {}): ModelItem {
  return {
    slug: "base-model",
    companySlug: "anthropic",
    companyName: "Anthropic",
    name: "Base Model",
    family: "Base",
    apiId: "base-v1",
    tier: "General",
    modalitiesIn: ["text", "image"],
    modalitiesOut: ["text"],
    contextTokens: 200_000,
    maxOutputTokens: 32_000,
    openWeights: false,
    license: null,
    parameterCountB: null,
    releasedAt: "2026-10-01",
    bestFor: "General",
    description: "",
    inputPerMtok: 4,
    outputPerMtok: 20,
    cachedInputPerMtok: null,
    intelligenceIndex: 70,
    intelligenceIndexName: null,
    intelligenceIndexDate: null,
    priceSourceUrl: "https://example.com",
    priceCheckedAt: "2026-12-01",
    providerDocsUrl: "https://example.com/docs",
    status: "active",
    cardBg: "#111",
    cardSpine: "#222",
    cardInk: "#eee",
    baseTiltDeg: 0,
    scores: [],
    ...overrides,
  };
}

describe("findDropInAlternatives", () => {
  it("matches output modality, required input modalities, and >= context while excluding inactive/pricier/unpriced", () => {
    const source = makeModel();
    const smallerCtx = makeModel({
      slug: "small-ctx",
      contextTokens: 128_000,
      inputPerMtok: 0.5,
      outputPerMtok: 2,
    });
    const textOnly = makeModel({
      slug: "text-only",
      modalitiesIn: ["text"],
      inputPerMtok: 0.5,
      outputPerMtok: 2,
    });
    const deprecated = makeModel({
      slug: "old",
      status: "deprecated",
      inputPerMtok: 0.5,
      outputPerMtok: 2,
    });
    const pricier = makeModel({
      slug: "pricier",
      inputPerMtok: 10,
      outputPerMtok: 40,
    });
    const unpriced = makeModel({
      slug: "unpriced",
      inputPerMtok: null,
      outputPerMtok: null,
    });
    const imageOut = makeModel({
      slug: "image-out",
      modalitiesOut: ["text", "image"],
      inputPerMtok: 1,
      outputPerMtok: 4,
    });
    const textAudioOut = makeModel({
      slug: "lyria-like",
      modalitiesOut: ["text", "audio"],
      inputPerMtok: 0,
      outputPerMtok: 0,
    });
    const dropInBest = makeModel({
      slug: "drop-in-best",
      name: "Drop In Best",
      apiId: "drop-best",
      contextTokens: 1_000_000,
      inputPerMtok: 2,
      outputPerMtok: 10,
      intelligenceIndex: 72,
      openWeights: true,
    });
    const dropInCheap = makeModel({
      slug: "drop-in-cheap",
      name: "Drop In Cheap",
      apiId: "drop-cheap",
      contextTokens: 200_000,
      inputPerMtok: 0.5,
      outputPerMtok: 2,
      intelligenceIndex: 65,
    });

    const alts = findDropInAlternatives(source, [
      source,
      smallerCtx,
      textOnly,
      deprecated,
      pricier,
      unpriced,
      imageOut,
      textAudioOut,
      dropInCheap,
      dropInBest,
    ]);

    expect(alts.map((a) => a.model.slug)).toEqual(["drop-in-best", "drop-in-cheap"]);
    expect(alts[0]!.savingsPct).toBeCloseTo(50, 1);
    expect(alts[0]!.reasons).toEqual(["-50% est. cost", "1M context", "Open weights"]);
  });

  it("returns empty array when limit is 0", () => {
    const source = makeModel();
    expect(findDropInAlternatives(source, [source], 0)).toEqual([]);
  });
});
