import { describe, expect, it } from "vitest";
import {
  deduplicateLiveBenchMatches,
  matchLiveBenchModelSlug,
  normalizeLiveBenchModelKey,
  parseCsvLine,
  parseLiveBenchSnapshot,
} from "@/lib/sync/livebench-sync";

describe("LiveBench Apache-2.0 parser & matching", () => {
  it("parses RFC-4180 CSV lines with quoted fields", () => {
    expect(parseCsvLine(`model-a,"12.5","80,0",91`)).toEqual(["model-a", "12.5", "80,0", "91"]);
  });

  it("computes unweighted category means, preserves missing cells, and drops invalid numbers", () => {
    const categories = {
      Coding: ["code_generation", "code_completion"],
      "Agentic Coding": ["javascript", "typescript"],
      Design: ["ui_layout"],
    };
    const csv = [
      "model,code_generation,code_completion,javascript,typescript,ui_layout",
      "claude-opus-4-6-thinking-auto-high-effort,80,70,60,,150",
      "gpt-5-mini-20260501,50,,40,60,72",
    ].join("\n");

    const snap = parseLiveBenchSnapshot(categories, csv, "2026_06_25");
    expect(snap.snapshotDate).toBe("2026-06-25");
    expect(snap.droppedValues).toBe(1); // 150 > 100 rejected
    expect(snap.categories.map((c) => c.slug)).toEqual([
      "livebench-overall",
      "livebench-coding",
      "livebench-agentic-coding",
      "livebench-design",
    ]);

    const opus = snap.rows[0]!;
    expect(opus.scoresBySlug["livebench-coding"]).toBe(75);
    expect(opus.scoresBySlug["livebench-agentic-coding"]).toBe(60);
    expect(opus.scoresBySlug["livebench-design"]).toBeUndefined();
    expect(opus.scoresBySlug["livebench-overall"]).toBe(67.5);

    const mini = snap.rows[1]!;
    expect(mini.scoresBySlug["livebench-design"]).toBe(72);
    expect(mini.scoresBySlug["livebench-agentic-coding"]).toBe(50);
  });

  it("matches model names conservatively without colliding distinct versions", () => {
    const catalog = ["claude-opus-4-5", "claude-opus-4-6", "gpt-5-mini"];
    expect(normalizeLiveBenchModelKey("claude-opus-4-6-thinking-auto-high-effort")).toBe(
      "claude-opus-4-6",
    );
    expect(matchLiveBenchModelSlug("claude-opus-4-6-thinking-auto-high-effort", catalog)).toBe(
      "claude-opus-4-6",
    );
    expect(matchLiveBenchModelSlug("claude-opus-4-7-xhigh-effort", catalog)).toBeNull();
    expect(matchLiveBenchModelSlug("gpt-5-mini-20260501", catalog)).toBe("gpt-5-mini");
  });

  it("deduplicates effort variants deterministically by picking highest effort regardless of order", () => {
    const deduped = deduplicateLiveBenchMatches([
      { slug: "gpt-5-5", upstreamModel: "gpt-5.5-xhigh", score: 79.9 },
      { slug: "gpt-5-5", upstreamModel: "gpt-5.5-high", score: 77.2 },
      { slug: "gpt-5-5", upstreamModel: "gpt-5.5", score: 75.0 },
    ]);
    expect(deduped).toEqual([{ slug: "gpt-5-5", upstreamModel: "gpt-5.5-xhigh", score: 79.9 }]);
  });
});
