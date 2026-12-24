import { describe, expect, it } from "vitest";
import { formatAccessLabel, formatOpenWeightsInline, resolveBestFor } from "@/lib/model-display";

describe("formatAccessLabel / formatOpenWeightsInline", () => {
  it("avoids repeating 'Open weights (Open weights)'", () => {
    expect(formatAccessLabel(false, null)).toBe("API only");
    expect(formatAccessLabel(false, null, "Hosted API only")).toBe("Hosted API only");
    expect(formatAccessLabel(true, null)).toBe("Open weights");
    expect(formatAccessLabel(true, "Open weights")).toBe("Open weights");
    expect(formatAccessLabel(true, "open-weight")).toBe("Open weights");
    expect(formatAccessLabel(true, "Apache 2.0")).toBe("Open weights (Apache 2.0)");

    expect(formatOpenWeightsInline(false, null)).toBeNull();
    expect(formatOpenWeightsInline(true, "Open weights")).toBe("Open weights");
    expect(formatOpenWeightsInline(true, "MIT")).toBe("Open weights (MIT)");
  });
});

describe("resolveBestFor", () => {
  it("keeps curated bestFor text when non-empty", () => {
    expect(
      resolveBestFor({
        bestFor: "Long-horizon coding agents",
        name: "Claude Opus 5.5",
        modalitiesIn: ["text"],
        modalitiesOut: ["text"],
        contextTokens: 1_000_000,
        outputPerMtok: 20,
        openWeights: false,
      }),
    ).toBe("Long-horizon coding agents");
  });

  it("derives concise factual fallbacks when bestFor is blank", () => {
    expect(
      resolveBestFor({
        bestFor: "",
        name: "Lyria 4",
        modalitiesIn: ["text"],
        modalitiesOut: ["audio"],
        contextTokens: 128_000,
        outputPerMtok: 5,
        openWeights: false,
      }),
    ).toBe("Audio & music generation");

    expect(
      resolveBestFor({
        bestFor: "",
        name: "Mistral 5 Nano",
        modalitiesIn: ["text", "image"],
        modalitiesOut: ["text"],
        contextTokens: 128_000,
        outputPerMtok: 0.4,
        openWeights: true,
      }),
    ).toBe("Fast, low-cost vision & text");

    expect(
      resolveBestFor({
        bestFor: "",
        name: "GPT-6.2 Cyber",
        modalitiesIn: ["text"],
        modalitiesOut: ["text"],
        contextTokens: 1_100_000,
        outputPerMtok: 40,
        openWeights: false,
      }),
    ).toBe("Security tasks · 1.1M context");
  });
});
