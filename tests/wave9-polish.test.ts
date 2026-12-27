import { describe, expect, it } from "vitest";
import { alignBenchmarks } from "@/lib/compare-matrix";
import { MODELS } from "@/lib/data/models";
import { parseLiveBenchSnapshot } from "@/lib/sync/livebench-sync";

describe("Wave 9: seed/sync safety, benchmark direction & calendar validation", () => {
  it("parseLiveBenchSnapshot rejects impossible calendar dates like 2026_02_31", () => {
    expect(() => parseLiveBenchSnapshot({ Coding: ["a"] }, "model,a\nm1,50", "2026_02_31")).toThrow(
      /Invalid LiveBench calendar date/i,
    );
    expect(() => parseLiveBenchSnapshot({ Coding: ["a"] }, "model,a\nm1,50", "2026_04_31")).toThrow(
      /Invalid LiveBench calendar date/i,
    );

    const ok = parseLiveBenchSnapshot({ Coding: ["a"] }, "model,a\nm1,50", "2026_02_28");
    expect(ok.snapshotDate).toBe("2026-02-28");
  });

  it("alignBenchmarks picks min winner for lower-is-better latency/error metrics and max otherwise", () => {
    const mA = {
      ...MODELS[0]!,
      slug: "model-a",
      scores: [
        {
          benchmarkSlug: "ttft",
          benchmarkName: "TTFT Latency",
          publisher: "Eval",
          kind: "independent" as const,
          valueText: "0.4",
          valueNum: 0.4,
          unit: "s",
          measuredAt: "2026-12-01",
          sourceUrl: "https://example.com",
          glossaryNote: "",
        },
        {
          benchmarkSlug: "swe-bench-verified",
          benchmarkName: "SWE-bench Verified",
          publisher: "Eval",
          kind: "independent" as const,
          valueText: "60%",
          valueNum: 60,
          unit: "%",
          measuredAt: "2026-12-01",
          sourceUrl: "https://example.com",
          glossaryNote: "",
        },
      ],
    };
    const mB = {
      ...MODELS[0]!,
      slug: "model-b",
      scores: [
        {
          benchmarkSlug: "ttft",
          benchmarkName: "TTFT Latency",
          publisher: "Eval",
          kind: "independent" as const,
          valueText: "1.2",
          valueNum: 1.2,
          unit: "s",
          measuredAt: "2026-12-01",
          sourceUrl: "https://example.com",
          glossaryNote: "",
        },
        {
          benchmarkSlug: "swe-bench-verified",
          benchmarkName: "SWE-bench Verified",
          publisher: "Eval",
          kind: "independent" as const,
          valueText: "75%",
          valueNum: 75,
          unit: "%",
          measuredAt: "2026-12-01",
          sourceUrl: "https://example.com",
          glossaryNote: "",
        },
      ],
    };

    const rows = alignBenchmarks([mA, mB]);
    const ttftRow = rows.find((r) => r.label === "TTFT Latency");
    const sweRow = rows.find((r) => r.label === "SWE-bench Verified");
    expect(ttftRow?.winnerIndexes).toEqual([0]); // 0.4s beats 1.2s
    expect(sweRow?.winnerIndexes).toEqual([1]); // 75% beats 60%
  });
});
