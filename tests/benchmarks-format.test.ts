import { describe, expect, it } from "vitest";
import type { BenchmarkScoreItem } from "@/lib/data/types";
import { expandBenchmarkScores } from "@/lib/benchmarks/format";

function makeScore(overrides: Partial<BenchmarkScoreItem>): BenchmarkScoreItem {
  return {
    benchmarkSlug: "seed-reported-notes",
    benchmarkName: "Reported Benchmarks",
    publisher: "Anthropic",
    kind: "lab",
    valueText: "",
    valueNum: null,
    unit: null,
    measuredAt: "2026-11-21",
    sourceUrl: "https://www.anthropic.com",
    glossaryNote: "Seed summary",
    ...overrides,
  };
}

describe("expandBenchmarkScores", () => {
  it("returns empty array for empty input", () => {
    expect(expandBenchmarkScores([])).toEqual([]);
  });

  it("preserves single-metric benchmarks cleanly intact", () => {
    const singleScores: BenchmarkScoreItem[] = [
      makeScore({
        benchmarkSlug: "swe-bench-verified",
        benchmarkName: "SWE-bench Verified",
        publisher: "Anthropic (lab-reported)",
        kind: "lab",
        valueText: "72.7%",
        valueNum: 72.7,
        unit: "%",
        measuredAt: "2025-05-22",
        sourceUrl: "https://www.anthropic.com/news/claude-4",
      }),
      makeScore({
        benchmarkSlug: "aa-intelligence-index",
        benchmarkName: "Artificial Analysis Intelligence Index",
        publisher: "Artificial Analysis",
        kind: "independent",
        valueText: "65",
        valueNum: 65,
        unit: "pts",
        measuredAt: "2026-11-21",
        sourceUrl: "https://artificialanalysis.ai/",
      }),
      makeScore({
        benchmarkSlug: "aa-output-speed",
        benchmarkName: "Output Speed",
        publisher: "Artificial Analysis",
        kind: "independent",
        valueText: "142 tok/s",
        valueNum: 142,
        unit: "tok/s",
        measuredAt: "2026-11-21",
        sourceUrl: "https://artificialanalysis.ai/",
      }),
    ];

    const expanded = expandBenchmarkScores(singleScores);
    expect(expanded).toHaveLength(3);

    expect(expanded[0]).toMatchObject({
      benchmarkSlug: "swe-bench-verified",
      name: "SWE-bench Verified",
      scoreLabel: "72.7%",
      detailNote: null,
      barPct: 72.7,
      isPercentage: true,
      kind: "lab",
      publisher: "Anthropic (lab-reported)",
      sourceUrl: "https://www.anthropic.com/news/claude-4",
      measuredAt: "2025-05-22",
    });

    expect(expanded[1]).toMatchObject({
      benchmarkSlug: "aa-intelligence-index",
      name: "Artificial Analysis Intelligence Index",
      scoreLabel: "65",
      detailNote: null,
      barPct: 65,
      isPercentage: false,
      kind: "independent",
      publisher: "Artificial Analysis",
      sourceUrl: "https://artificialanalysis.ai/",
    });

    expect(expanded[2]).toMatchObject({
      benchmarkSlug: "aa-output-speed",
      name: "Output Speed",
      scoreLabel: "142 tok/s",
      detailNote: null,
      barPct: null,
      isPercentage: false,
    });
  });

  it("splits compound Reported Benchmarks and Lab-reported comma sub-metrics", () => {
    const compound = makeScore({
      valueText:
        "Arena Agent Index: 1,448, #1 (18 Nov) · Epoch ECI: 173.5 · Artificial Analysis Index: 65 at $26.54/task (max), 62 at $9.08 (high) · SemiAnalysis GDPx: 16.4% · ARC-AGI-3: 81.17% standard, 97.72% with provider adapter · Lab-reported: FrontierCode 2.0 49.1%, Remote Labor Index 41.3%",
    });

    const expanded = expandBenchmarkScores([compound]);
    expect(expanded).toHaveLength(7);

    expect(expanded[0]).toMatchObject({
      name: "Arena Agent Index",
      scoreLabel: "1,448",
      detailNote: "#1 (18 Nov)",
      barPct: null,
    });

    expect(expanded[1]).toMatchObject({
      name: "Epoch ECI",
      scoreLabel: "173.5",
      detailNote: null,
      barPct: null,
    });

    expect(expanded[2]).toMatchObject({
      name: "Artificial Analysis Index",
      scoreLabel: "65",
      detailNote: "at $26.54/task (max), 62 at $9.08 (high)",
      barPct: 65,
      isPercentage: false,
    });

    expect(expanded[3]).toMatchObject({
      name: "SemiAnalysis GDPx",
      scoreLabel: "16.4%",
      detailNote: null,
      barPct: 16.4,
      isPercentage: true,
    });

    expect(expanded[4]).toMatchObject({
      name: "ARC-AGI-3",
      scoreLabel: "81.17%",
      detailNote: "standard, 97.72% with provider adapter",
      barPct: 81.17,
      isPercentage: true,
    });

    expect(expanded[5]).toMatchObject({
      name: "FrontierCode 2.0",
      scoreLabel: "49.1%",
      detailNote: null,
      barPct: 49.1,
      isPercentage: true,
      kind: "lab",
    });

    expect(expanded[6]).toMatchObject({
      name: "Remote Labor Index",
      scoreLabel: "41.3%",
      detailNote: null,
      barPct: 41.3,
      isPercentage: true,
      kind: "lab",
    });
  });

  it("handles diverse Lab-reported formats without breaking parenthesized colons or prose commas", () => {
    const cases = makeScore({
      valueText: [
        "Lab-reported: Artificial Analysis Index 61 (#3), Vals Index 70.9% (#2), AA Coding Agent Index 58.6 (#1)",
        "Lab-reported: MedChemBench 84.5%, GDPval v2 up 6.2 pts with 22% fewer output tokens",
        "Lab-reported: DeepSWE v1.1 75.7 (Opus 5.5: 74.2)",
        "Lab-reported FrontierCode 2.0: 45.5%",
        "Lab-reported: #1 on CursorBench 4.0",
        "Lab-reported: nearly level with Opus 5.5 on GDPval-AA, about 400 points above Sonnet 5",
      ].join(" · "),
    });

    const expanded = expandBenchmarkScores([cases]);
    expect(expanded).toHaveLength(9);

    expect(expanded[0]).toMatchObject({
      name: "Artificial Analysis Index",
      scoreLabel: "61",
      detailNote: "#3",
      barPct: 61,
      kind: "lab",
    });
    expect(expanded[1]).toMatchObject({
      name: "Vals Index",
      scoreLabel: "70.9%",
      detailNote: "#2",
      barPct: 70.9,
      kind: "lab",
    });
    expect(expanded[2]).toMatchObject({
      name: "AA Coding Agent Index",
      scoreLabel: "58.6",
      detailNote: "#1",
      barPct: 58.6,
      kind: "lab",
    });
    expect(expanded[3]).toMatchObject({
      name: "MedChemBench",
      scoreLabel: "84.5%",
      barPct: 84.5,
      kind: "lab",
    });
    expect(expanded[4]).toMatchObject({
      name: "GDPval v2",
      scoreLabel: "+6.2 pts",
      detailNote: "with 22% fewer output tokens",
      barPct: null,
      kind: "lab",
    });
    expect(expanded[5]).toMatchObject({
      name: "DeepSWE v1.1",
      scoreLabel: "75.7",
      detailNote: "Opus 5.5: 74.2",
      barPct: null,
      kind: "lab",
    });
    expect(expanded[6]).toMatchObject({
      name: "FrontierCode 2.0",
      scoreLabel: "45.5%",
      barPct: 45.5,
      kind: "lab",
    });
    expect(expanded[7]).toMatchObject({
      name: "CursorBench 4.0",
      scoreLabel: "#1",
      detailNote: null,
      barPct: null,
      kind: "lab",
    });
    expect(expanded[8]).toMatchObject({
      name: "Lab-reported",
      scoreLabel: "Note",
      detailNote: "nearly level with Opus 5.5 on GDPval-AA, about 400 points above Sonnet 5",
      barPct: null,
      kind: "lab",
    });
  });

  it("handles rank-first entries, ratios, speeds, and unlabelled notes safely", () => {
    const score = makeScore({
      valueText: [
        "Arena Agent Index: #2, 1,336 at median $2.82/task (20 Nov)",
        "Arena Agent Index: #3 (Max)",
        "Vals offensive-cyber task: 16.3 of 21 vs 15.7 for GPT-6 Sol Daybreak (20 Oct)",
        "Baseten serving speed: about 2,060 tokens/s on 8 B300 GPUs, single request",
        "Priced 90% below Haiku 4.5 for prompts up to 100K tokens (Anthropic)",
      ].join(" · "),
    });

    const expanded = expandBenchmarkScores([score]);
    expect(expanded).toHaveLength(5);

    expect(expanded[0]).toMatchObject({
      name: "Arena Agent Index",
      scoreLabel: "1,336",
      detailNote: "#2, at median $2.82/task (20 Nov)",
      barPct: null,
    });
    expect(expanded[1]).toMatchObject({
      name: "Arena Agent Index",
      scoreLabel: "#3",
      detailNote: "Max",
      barPct: null,
    });
    expect(expanded[2]).toMatchObject({
      name: "Vals offensive-cyber task",
      scoreLabel: "16.3 / 21",
      detailNote: "vs 15.7 for GPT-6 Sol Daybreak (20 Oct)",
      barPct: null,
    });
    expect(expanded[3]).toMatchObject({
      name: "Baseten serving speed",
      scoreLabel: "~2,060 tok/s",
      detailNote: "on 8 B300 GPUs, single request",
      barPct: null,
    });
    expect(expanded[4]).toMatchObject({
      name: "Reported Benchmarks",
      scoreLabel: "—",
      detailNote: "Priced 90% below Haiku 4.5 for prompts up to 100K tokens (Anthropic)",
      barPct: null,
    });
  });

  it("splits generic multi-entry middle-dot text with Name: Value segments", () => {
    const customCompound = makeScore({
      benchmarkSlug: "custom-summary",
      benchmarkName: "Custom Summary",
      kind: "independent",
      valueText: "SWE-bench Verified: 68.4% · GPQA Diamond: 79.2%",
    });

    const expanded = expandBenchmarkScores([customCompound]);
    expect(expanded).toHaveLength(2);
    expect(expanded[0]).toMatchObject({
      name: "SWE-bench Verified",
      scoreLabel: "68.4%",
      barPct: 68.4,
      kind: "independent",
    });
    expect(expanded[1]).toMatchObject({
      name: "GPQA Diamond",
      scoreLabel: "79.2%",
      barPct: 79.2,
      kind: "independent",
    });
  });

  it("returns negative numericValue for 'down' deltas so regressions never win max comparisons", () => {
    const downScore = makeScore({
      valueText: "Lab-reported: GDPval v2 down 6.2 pts with 22% fewer output tokens",
    });
    const expanded = expandBenchmarkScores([downScore]);
    expect(expanded).toHaveLength(1);
    expect(expanded[0]?.scoreLabel).toBe("-6.2 pts");
    expect(expanded[0]?.numericValue).toBe(-6.2);
  });
});
