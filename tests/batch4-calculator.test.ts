import { describe, expect, it } from "vitest";
import type { ModelItem } from "@/lib/data/types";
import {
  MAX_REQUESTS_PER_DAY,
  WORKLOAD_PRESETS,
  buildApiSnippets,
  estimateWorkloadCost,
  findCheaperAlternatives,
  formatSavingsPct,
  formatUsd,
  getModalityCategory,
  isLegacyGenerationSlug,
  parseWorkloadParamsFromSearchParams,
  serializeWorkloadParamsToSearchParams,
} from "@/lib/calculator";

function makeModel(overrides: Partial<ModelItem> = {}): ModelItem {
  return {
    slug: "test-model",
    companySlug: "openai",
    companyName: "OpenAI",
    name: "Test Model",
    family: "Test",
    apiId: "gpt-4.1",
    tier: "General",
    modalitiesIn: ["text"],
    modalitiesOut: ["text"],
    contextTokens: 128000,
    maxOutputTokens: 16384,
    openWeights: false,
    license: null,
    parameterCountB: null,
    releasedAt: "2026-04-01",
    bestFor: "General tasks",
    description: "Test model fixture",
    inputPerMtok: 2,
    outputPerMtok: 8,
    cachedInputPerMtok: null,
    intelligenceIndex: 70,
    intelligenceIndexName: "AA Index",
    intelligenceIndexDate: "2026-04-01",
    priceSourceUrl: "https://example.com",
    priceCheckedAt: "2026-04-01",
    providerDocsUrl: "https://example.com/docs",
    status: "active",
    cardBg: "#141414",
    cardSpine: "#10a37f",
    cardInk: "#f4f1ea",
    baseTiltDeg: 0,
    scores: [],
    ...overrides,
  };
}

describe("WORKLOAD_PRESETS", () => {
  it("exposes expected chat, coding, and bulk preset definitions", () => {
    expect(WORKLOAD_PRESETS.chat).toEqual({
      id: "chat",
      label: "Chat / Assistant",
      inputTokensPerReq: 1500,
      outputTokensPerReq: 400,
      requestsPerDay: 1000,
      cacheHitRatio: 0.2,
    });
    expect(WORKLOAD_PRESETS.coding).toEqual({
      id: "coding",
      label: "Coding Agent",
      inputTokensPerReq: 12000,
      outputTokensPerReq: 1500,
      requestsPerDay: 250,
      cacheHitRatio: 0.5,
    });
    expect(WORKLOAD_PRESETS.bulk).toEqual({
      id: "bulk",
      label: "Bulk Summarization",
      inputTokensPerReq: 8000,
      outputTokensPerReq: 500,
      requestsPerDay: 5000,
      cacheHitRatio: 0,
    });
  });
});

describe("estimateWorkloadCost", () => {
  it("computes standard costs using regular input price when cachedInputPerMtok is null", () => {
    const model = makeModel({
      inputPerMtok: 2,
      outputPerMtok: 8,
      cachedInputPerMtok: null,
    });
    const est = estimateWorkloadCost(model, {
      inputTokensPerReq: 10_000,
      outputTokensPerReq: 1_000,
      requestsPerDay: 100,
      cacheHitRatio: 0.5,
    });

    // Input: 10k * $2/1M = $0.02; Output: 1k * $8/1M = $0.008 -> $0.028/req
    expect(est.hasPricing).toBe(true);
    expect(est.perRequestUsd).toBeCloseTo(0.028, 8);
    expect(est.dailyUsd).toBeCloseTo(2.8, 8);
    expect(est.monthlyUsd).toBeCloseTo(84, 8);
    expect(est.annualUsd).toBeCloseTo(1022, 8);
  });

  it("applies cachedInputPerMtok when available", () => {
    const model = makeModel({
      inputPerMtok: 2,
      outputPerMtok: 8,
      cachedInputPerMtok: 0.5,
    });
    const est = estimateWorkloadCost(model, {
      inputTokensPerReq: 10_000,
      outputTokensPerReq: 1_000,
      requestsPerDay: 100,
      cacheHitRatio: 0.5,
    });

    // Uncached: 5k * $2/1M = $0.01; Cached: 5k * $0.5/1M = $0.0025; Output: 1k * $8/1M = $0.008 -> $0.0205
    expect(est.hasPricing).toBe(true);
    expect(est.perRequestUsd).toBeCloseTo(0.0205, 8);
    expect(est.dailyUsd).toBeCloseTo(2.05, 8);
    expect(est.monthlyUsd).toBeCloseTo(61.5, 8);
    expect(est.annualUsd).toBeCloseTo(748.25, 8);
  });

  it("supports zero-price free models cleanly", () => {
    const freeModel = makeModel({
      inputPerMtok: 0,
      outputPerMtok: 0,
      cachedInputPerMtok: 0,
    });
    const est = estimateWorkloadCost(freeModel, WORKLOAD_PRESETS.chat);

    expect(est.hasPricing).toBe(true);
    expect(est.perRequestUsd).toBe(0);
    expect(est.dailyUsd).toBe(0);
    expect(est.monthlyUsd).toBe(0);
    expect(est.annualUsd).toBe(0);
    expect(formatUsd(est.monthlyUsd)).toBe("$0.00");
  });

  it("returns hasPricing: false and null costs when both input and output prices are null", () => {
    const unpriced = makeModel({
      inputPerMtok: null,
      outputPerMtok: null,
      cachedInputPerMtok: null,
    });
    const est = estimateWorkloadCost(unpriced, WORKLOAD_PRESETS.chat);

    expect(est).toEqual({
      hasPricing: false,
      perRequestUsd: null,
      dailyUsd: null,
      monthlyUsd: null,
      annualUsd: null,
    });
  });

  it("guards against NaN, negative prices, and out-of-range workload params", () => {
    const badPrice = makeModel({
      inputPerMtok: Number.NaN,
      outputPerMtok: 5,
    });
    expect(estimateWorkloadCost(badPrice, WORKLOAD_PRESETS.chat).hasPricing).toBe(false);

    const negPrice = makeModel({
      inputPerMtok: 2,
      outputPerMtok: -1,
    });
    expect(estimateWorkloadCost(negPrice, WORKLOAD_PRESETS.chat).hasPricing).toBe(false);

    // Invalid workload inputs clamp safely
    const valid = makeModel({
      inputPerMtok: 4,
      outputPerMtok: 10,
      cachedInputPerMtok: 1,
    });
    const clamped = estimateWorkloadCost(valid, {
      inputTokensPerReq: -500,
      outputTokensPerReq: Number.NaN,
      requestsPerDay: -10,
      cacheHitRatio: 3.5,
    });
    expect(clamped.hasPricing).toBe(true);
    expect(clamped.perRequestUsd).toBe(0);
    expect(clamped.dailyUsd).toBe(0);
    expect(clamped.monthlyUsd).toBe(0);
    expect(clamped.annualUsd).toBe(0);

    // Cache hit ratio > 1 clamps to 1
    const fullCache = estimateWorkloadCost(valid, {
      inputTokensPerReq: 1_000_000,
      outputTokensPerReq: 0,
      requestsPerDay: 1,
      cacheHitRatio: 5,
    });
    expect(fullCache.perRequestUsd).toBeCloseTo(1, 8);
  });

  it("rejects partial pricing instead of treating missing input or output price as $0", () => {
    const missingOutput = makeModel({ inputPerMtok: 5, outputPerMtok: null });
    expect(estimateWorkloadCost(missingOutput, WORKLOAD_PRESETS.chat)).toEqual({
      hasPricing: false,
      perRequestUsd: null,
      dailyUsd: null,
      monthlyUsd: null,
      annualUsd: null,
    });

    const missingInput = makeModel({ inputPerMtok: null, outputPerMtok: 10 });
    expect(estimateWorkloadCost(missingInput, WORKLOAD_PRESETS.chat).hasPricing).toBe(false);
  });

  it("formats tiny and near-100% savings accurately without rounding to -0% or -100%", () => {
    expect(formatSavingsPct(0)).toBe("0%");
    expect(formatSavingsPct(0.3)).toBe("-<1%");
    expect(formatSavingsPct(12.6)).toBe("-13%");
    expect(formatSavingsPct(99.51)).toBe("-99%");
    expect(formatSavingsPct(100)).toBe("-100%");
  });

  it("applies reasoningTokenMultiplier, cacheWriteMultiplier, and batchDiscount safely", () => {
    const model = makeModel({
      inputPerMtok: 4,
      outputPerMtok: 10,
      cachedInputPerMtok: 1,
    });
    const baseParams = {
      inputTokensPerReq: 10_000,
      outputTokensPerReq: 1_000,
      requestsPerDay: 100,
      cacheHitRatio: 0.5,
    };
    const base = estimateWorkloadCost(model, baseParams);
    // Uncached: 5k * 4/1M = 0.02; Cached: 5k * 1/1M = 0.005; Output: 1k * 10/1M = 0.01 -> 0.035/req
    expect(base.perRequestUsd).toBeCloseTo(0.035, 8);

    // +100% reasoning tokens doubles output cost (+0.01 -> 0.045/req)
    const reasoning = estimateWorkloadCost(model, {
      ...baseParams,
      reasoningTokenMultiplier: 1,
    });
    expect(reasoning.perRequestUsd).toBeCloseTo(0.045, 8);

    // Cache write 1.25x multiplies uncached input (0.02 * 1.25 = 0.025 + 0.005 + 0.01 = 0.04)
    const cacheWrite = estimateWorkloadCost(model, {
      ...baseParams,
      cacheWriteMultiplier: 1.25,
    });
    expect(cacheWrite.perRequestUsd).toBeCloseTo(0.04, 8);

    // Cache write does not penalize when cacheHitRatio is 0
    const noCache = estimateWorkloadCost(model, {
      ...baseParams,
      cacheHitRatio: 0,
      cacheWriteMultiplier: 1.25,
    });
    expect(noCache.perRequestUsd).toBeCloseTo(0.05, 8);

    // Batch 50% discount halves total
    const batch = estimateWorkloadCost(model, {
      ...baseParams,
      reasoningTokenMultiplier: 1,
      batchDiscount: true,
    });
    expect(batch.perRequestUsd).toBeCloseTo(0.0225, 8);

    // URL serialization round-trip skips default chat workload
    const emptyQs = new URLSearchParams();
    serializeWorkloadParamsToSearchParams(WORKLOAD_PRESETS.chat, emptyQs);
    expect(emptyQs.toString()).toBe("");
    expect(parseWorkloadParamsFromSearchParams(emptyQs)).toBeNull();

    const customQs = new URLSearchParams();
    serializeWorkloadParamsToSearchParams(
      {
        inputTokensPerReq: 5000,
        outputTokensPerReq: 800,
        requestsPerDay: MAX_REQUESTS_PER_DAY + 100,
        cacheHitRatio: 0.4,
        reasoningTokenMultiplier: 0.5,
        cacheWriteMultiplier: 1.25,
        batchDiscount: true,
      },
      customQs,
    );
    const hydrated = parseWorkloadParamsFromSearchParams(customQs);
    expect(hydrated).toEqual({
      inputTokensPerReq: 5000,
      outputTokensPerReq: 800,
      requestsPerDay: MAX_REQUESTS_PER_DAY,
      cacheHitRatio: 0.4,
      reasoningTokenMultiplier: 0.5,
      cacheWriteMultiplier: 1.25,
      batchDiscount: true,
    });
  });
});

describe("findCheaperAlternatives", () => {
  it("returns up to limit active models strictly cheaper than target, excluding inactive and equal/more expensive", () => {
    const target = makeModel({
      slug: "flagship",
      name: "Flagship",
      inputPerMtok: 10,
      outputPerMtok: 30,
      intelligenceIndex: 80,
    });
    const equalCost = makeModel({
      slug: "equal-cost",
      name: "Equal Cost",
      inputPerMtok: 10,
      outputPerMtok: 30,
      intelligenceIndex: 85,
    });
    const moreExpensive = makeModel({
      slug: "expensive",
      name: "Expensive",
      inputPerMtok: 15,
      outputPerMtok: 60,
      intelligenceIndex: 90,
    });
    const inactiveLegacy = makeModel({
      slug: "legacy-cheap",
      name: "Legacy Cheap",
      inputPerMtok: 0.5,
      outputPerMtok: 1,
      intelligenceIndex: 82,
      status: "legacy",
    });
    const pendingModel = makeModel({
      slug: "pending-cheap",
      name: "Pending Cheap",
      inputPerMtok: 0.5,
      outputPerMtok: 1,
      intelligenceIndex: 82,
      status: "pending",
    });
    const unpriced = makeModel({
      slug: "unpriced",
      name: "Unpriced",
      inputPerMtok: null,
      outputPerMtok: null,
      intelligenceIndex: 82,
    });
    const altCapable = makeModel({
      slug: "alt-capable",
      name: "Alt Capable",
      inputPerMtok: 3,
      outputPerMtok: 15,
      intelligenceIndex: 76,
    });
    const altBudget = makeModel({
      slug: "alt-budget",
      name: "Alt Budget",
      inputPerMtok: 0.5,
      outputPerMtok: 2,
      intelligenceIndex: 68,
    });
    const altMid = makeModel({
      slug: "alt-mid",
      name: "Alt Mid",
      inputPerMtok: 1.5,
      outputPerMtok: 6,
      intelligenceIndex: 72,
    });
    const altLow = makeModel({
      slug: "alt-low",
      name: "Alt Low",
      inputPerMtok: 0.1,
      outputPerMtok: 0.4,
      intelligenceIndex: 55,
    });

    const alts = findCheaperAlternatives(
      target,
      [
        target,
        equalCost,
        moreExpensive,
        inactiveLegacy,
        pendingModel,
        unpriced,
        altLow,
        altBudget,
        altMid,
        altCapable,
      ],
      WORKLOAD_PRESETS.chat,
      3,
    );

    expect(alts.map((a) => a.model.slug)).toEqual(["alt-capable", "alt-mid", "alt-budget"]);
    for (const alt of alts) {
      expect(alt.savingsPct).toBeGreaterThan(0);
      expect(alt.savingsPct).toBeLessThanOrEqual(100);
      expect(alt.savingsUsd).toBeGreaterThan(0);
    }
  });

  it("returns empty array when target has no pricing or is free", () => {
    const free = makeModel({ slug: "free", inputPerMtok: 0, outputPerMtok: 0 });
    const other = makeModel({ slug: "other", inputPerMtok: 1, outputPerMtok: 2 });
    expect(findCheaperAlternatives(free, [free, other], WORKLOAD_PRESETS.chat)).toEqual([]);

    const unpriced = makeModel({ slug: "unpriced", inputPerMtok: null, outputPerMtok: null });
    expect(findCheaperAlternatives(unpriced, [unpriced, other], WORKLOAD_PRESETS.chat)).toEqual([]);
  });

  it("matches output modality so image models only get image alternatives and text excludes image/video", () => {
    expect(getModalityCategory(makeModel({ modalitiesOut: ["text", "image"] }))).toBe("image");
    expect(getModalityCategory(makeModel({ modalitiesOut: ["video"] }))).toBe("video");
    expect(getModalityCategory(makeModel({ modalitiesOut: ["audio"] }))).toBe("audio");
    expect(getModalityCategory(makeModel({ modalitiesOut: ["text", "audio"] }))).toBe("text");

    const nanoBanana3 = makeModel({
      slug: "nano-banana-3",
      name: "Nano Banana 3",
      modalitiesOut: ["text", "image"],
      inputPerMtok: 10,
      outputPerMtok: 40,
      intelligenceIndex: null,
      releasedAt: "2026-12-01",
    });
    const nanoBanana21 = makeModel({
      slug: "nano-banana-2-1",
      name: "Nano Banana 2.1",
      modalitiesOut: ["image"],
      inputPerMtok: 4,
      outputPerMtok: 20,
      intelligenceIndex: null,
      priceCheckedAt: "2026-12-10",
      contextTokens: 32000,
      releasedAt: "2026-08-01",
    });
    const textChatLlm = makeModel({
      slug: "cheap-chat-llm",
      name: "Cheap Chat LLM",
      modalitiesOut: ["text"],
      inputPerMtok: 0.5,
      outputPerMtok: 1,
      intelligenceIndex: 80,
      priceCheckedAt: "2026-12-10",
      releasedAt: "2026-12-01",
    });
    const videoGen = makeModel({
      slug: "veo-cheap",
      name: "Veo Cheap",
      modalitiesOut: ["video"],
      inputPerMtok: 1,
      outputPerMtok: 2,
      releasedAt: "2026-12-01",
    });

    const imageAlts = findCheaperAlternatives(
      nanoBanana3,
      [nanoBanana3, textChatLlm, videoGen, nanoBanana21],
      WORKLOAD_PRESETS.chat,
      3,
    );
    expect(imageAlts.map((a) => a.model.slug)).toEqual(["nano-banana-2-1"]);
    expect(imageAlts[0]?.modalityCategory).toBe("image");
    expect(imageAlts[0]?.priceCheckedAt).toBe("2026-12-10");
    expect(imageAlts[0]?.contextTokens).toBe(32000);
    expect(imageAlts[0]?.intelligenceIndex).toBeNull();

    const textTarget = makeModel({
      slug: "flagship-text",
      name: "Flagship Text",
      modalitiesOut: ["text"],
      inputPerMtok: 15,
      outputPerMtok: 60,
      intelligenceIndex: 82,
      releasedAt: "2026-12-01",
    });
    const textAlts = findCheaperAlternatives(
      textTarget,
      [textTarget, nanoBanana21, videoGen, textChatLlm],
      WORKLOAD_PRESETS.chat,
      3,
    );
    expect(textAlts.map((a) => a.model.slug)).toEqual(["cheap-chat-llm"]);
    expect(textAlts[0]?.modalityCategory).toBe("text");
  });

  it("excludes legacy generation slugs and models >365 days older when newer alternatives exist, and prioritizes scored & verified peers", () => {
    expect(isLegacyGenerationSlug("claude-sonnet-4")).toBe(true);
    expect(isLegacyGenerationSlug("gpt-4-1")).toBe(true);
    expect(isLegacyGenerationSlug("gpt-4o")).toBe(true);
    expect(isLegacyGenerationSlug("claude-opus-5-5")).toBe(false);
    expect(isLegacyGenerationSlug("o4-mini")).toBe(false);

    const target = makeModel({
      slug: "frontier-x",
      name: "Frontier X",
      inputPerMtok: 10,
      outputPerMtok: 40,
      intelligenceIndex: 80,
      releasedAt: "2026-12-01",
    });
    const knownLegacySlug = makeModel({
      slug: "claude-sonnet-4",
      name: "Claude Sonnet 4",
      inputPerMtok: 3,
      outputPerMtok: 15,
      intelligenceIndex: 79,
      releasedAt: "2026-10-01",
    });
    const tooOldByDate = makeModel({
      slug: "ancient-model",
      name: "Ancient Model",
      inputPerMtok: 2,
      outputPerMtok: 8,
      intelligenceIndex: 78,
      releasedAt: "2025-01-01",
    });
    const scoredUnverified = makeModel({
      slug: "scored-unverified",
      name: "Scored Unverified",
      inputPerMtok: 4,
      outputPerMtok: 12,
      intelligenceIndex: 77,
      priceCheckedAt: null,
      releasedAt: "2026-11-01",
    });
    const scoredVerifiedPeer = makeModel({
      slug: "scored-verified-peer",
      name: "Scored Verified Peer",
      inputPerMtok: 5,
      outputPerMtok: 20,
      intelligenceIndex: 75,
      priceCheckedAt: "2026-12-15",
      contextTokens: 131072,
      releasedAt: "2026-11-15",
    });
    const scoredVerifiedCheap = makeModel({
      slug: "scored-verified-cheap",
      name: "Scored Verified Cheap",
      inputPerMtok: 0.5,
      outputPerMtok: 2,
      intelligenceIndex: 75,
      priceCheckedAt: "2026-12-15",
      releasedAt: "2026-11-20",
    });
    const unscoredVerified = makeModel({
      slug: "unscored-verified",
      name: "Unscored Verified",
      inputPerMtok: 3,
      outputPerMtok: 10,
      intelligenceIndex: null,
      priceCheckedAt: "2026-12-15",
      releasedAt: "2026-11-25",
    });

    const alts = findCheaperAlternatives(
      target,
      [
        target,
        knownLegacySlug,
        tooOldByDate,
        unscoredVerified,
        scoredUnverified,
        scoredVerifiedCheap,
        scoredVerifiedPeer,
      ],
      WORKLOAD_PRESETS.chat,
      3,
    );

    // Scored + verified come first (tie on II 75 -> closest lower monthlyUsd first), then scored + unverified
    expect(alts.map((a) => a.model.slug)).toEqual([
      "scored-verified-peer",
      "scored-verified-cheap",
      "scored-unverified",
    ]);
    expect(alts[0]?.intelligenceIndex).toBe(75);
    expect(alts[0]?.contextTokens).toBe(131072);
    expect(alts[0]?.priceCheckedAt).toBe("2026-12-15");

    // Falls back to >365d older model only when no newer valid alternatives exist
    const fallbackOld = findCheaperAlternatives(
      target,
      [target, knownLegacySlug, tooOldByDate],
      WORKLOAD_PRESETS.chat,
      3,
    );
    expect(fallbackOld.map((a) => a.model.slug)).toEqual(["ancient-model"]);
  });
});

describe("buildApiSnippets", () => {
  it("builds OpenAI snippets without ollama for proprietary OpenAI model", () => {
    const openaiModel = makeModel({
      slug: "gpt-4-1",
      companySlug: "openai",
      apiId: "gpt-4.1",
      openWeights: false,
    });
    const snippets = buildApiSnippets(openaiModel);

    expect(snippets.modelId).toBe("gpt-4.1");
    expect(snippets.curl).toContain("https://api.openai.com/v1/chat/completions");
    expect(snippets.curl).toContain('"model": "gpt-4.1"');
    expect(snippets.typescript).toContain('import OpenAI from "openai"');
    expect(snippets.typescript).toContain('model: "gpt-4.1"');
    expect(snippets.python).toContain("from openai import OpenAI");
    expect(snippets.python).toContain('model="gpt-4.1"');
    expect(snippets.ollama).toBeUndefined();
  });

  it("builds OpenRouter snippets and ollama command for open-weights model with vendor/model apiId", () => {
    const llama = makeModel({
      slug: "llama-4-maverick",
      companySlug: "meta",
      apiId: "meta-llama/llama-4-maverick",
      openWeights: true,
    });
    const snippets = buildApiSnippets(llama);

    expect(snippets.modelId).toBe("meta-llama/llama-4-maverick");
    expect(snippets.curl).toContain("https://openrouter.ai/api/v1/chat/completions");
    expect(snippets.curl).toContain("OPENROUTER_API_KEY");
    expect(snippets.typescript).toContain("https://openrouter.ai/api/v1");
    expect(snippets.python).toContain("https://openrouter.ai/api/v1");
    expect(snippets.ollama).toBe("ollama run llama4:maverick");
  });

  it("falls back to slug when apiId is null and exposes honest comment-only ollama fallback when unverified", () => {
    const dirty = makeModel({
      slug: "custom-model",
      companySlug: "meta",
      apiId: "bad\u0000\r\n' && rm -rf /",
      openWeights: true,
    });
    const snippets = buildApiSnippets(dirty);

    expect(snippets.modelId).not.toMatch(/[\u0000-\u001F\u007F]/);
    expect(snippets.curl).not.toContain("\u0000");
    expect(snippets.curl).toContain("'\\''");
    expect(snippets.ollama).toContain("No verified Ollama tag mapped yet");
    expect(snippets.ollama).not.toContain("ollama run");
    expect(snippets.ollama).toContain("https://ollama.com/search?q=");

    const fallback = makeModel({
      slug: "qwen3-235b",
      companySlug: "qwen",
      apiId: null,
      openWeights: true,
    });
    const fallbackSnippets = buildApiSnippets(fallback);
    expect(fallbackSnippets.modelId).toBe("qwen3-235b");
    expect(fallbackSnippets.ollama).toBe("ollama run qwen3");
  });

  it("supports explicit Direct Provider vs OpenRouter mode override", () => {
    const routedAnthropic = makeModel({
      slug: "claude-opus-5-5",
      companySlug: "anthropic",
      apiId: "anthropic/claude-opus-5-5",
      openWeights: false,
    });

    const autoSnippets = buildApiSnippets(routedAnthropic);
    expect(autoSnippets.provider).toBe("openrouter");
    expect(autoSnippets.hasDirectProvider).toBe(true);
    expect(autoSnippets.curl).toContain("openrouter.ai");

    const directSnippets = buildApiSnippets(routedAnthropic, { providerMode: "direct" });
    expect(directSnippets.provider).toBe("direct");
    expect(directSnippets.modelId).toBe("claude-opus-5-5");
    expect(directSnippets.curl).toContain("https://api.anthropic.com/v1/messages");
    expect(directSnippets.typescript).toContain("@anthropic-ai/sdk");

    const openaiDirect = makeModel({
      slug: "gpt-5",
      companySlug: "openai",
      apiId: "gpt-5",
      openWeights: false,
    });
    const forcedOr = buildApiSnippets(openaiDirect, { providerMode: "openrouter" });
    expect(forcedOr.provider).toBe("openrouter");
    expect(forcedOr.curl).toContain("openrouter.ai");
  });
});
