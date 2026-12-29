import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { computeSnapshotDateLabel } from "@/components/CategoryBenchmarksView";
import { getChangelogData, resolveChangelogKindFilter } from "@/lib/changelog";
import { getExploreFixturePoints } from "@/lib/data/explore-fixture";
import type { ChartPoint } from "@/lib/data/types";
import { GLOSSARY_TERMS } from "@/lib/glossary";
import { normalizeSeedDataset } from "@/scripts/seed";
import { selectVisibleLabels, type PlottedPoint } from "@/views/explore/chart-math";
import { estimateTenKChats } from "@/views/explore/ExploreInsights";

const origDbUrl = process.env.DATABASE_URL;

afterEach(() => {
  if (origDbUrl === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = origDbUrl;
  }
});

describe("Brutal review trust, math & provenance fixes", () => {
  it("estimateTenKChats matches WORKLOAD_PRESETS.chat (1.5K in / 400 out × 10K) and preserves null", () => {
    // 10,000 * 1,500 = 15M input tokens; 10,000 * 400 = 4M output tokens
    // At $2 in / $10 out: 15 * 2 + 4 * 10 = $70
    expect(estimateTenKChats({ inputPerMtok: 2, outputPerMtok: 10 })).toBeCloseTo(70, 6);
    expect(estimateTenKChats({ inputPerMtok: null, outputPerMtok: 10 })).toBeNull();
    expect(estimateTenKChats({ inputPerMtok: 2, outputPerMtok: null })).toBeNull();
  });

  it("computeSnapshotDateLabel returns actual date range across unsorted dates", () => {
    expect(computeSnapshotDateLabel(["2026-11-10", "2026-12-01", "2026-11-22"])).toBe(
      "2026-11-10–2026-12-01",
    );
    expect(computeSnapshotDateLabel(["2026-12-01", "2026-12-01"])).toBe("2026-12-01");
    expect(computeSnapshotDateLabel([])).toBe("—");
    expect(computeSnapshotDateLabel(["invalid", ""])).toBe("—");
  });

  it("selectVisibleLabels prioritizes pinned, Pareto-frontier, and higher-scored models", () => {
    const base = getExploreFixturePoints()[0]!;
    const lowPoint: ChartPoint = {
      ...base,
      slug: "low-score",
      name: "Low Score Model",
      blendedPerMtok: 5,
      intelligenceIndex: 45,
    };
    const highFrontierPoint: ChartPoint = {
      ...base,
      slug: "high-score",
      name: "High Score Model",
      blendedPerMtok: 2,
      intelligenceIndex: 75,
    };
    const pinnedLowPoint: ChartPoint = {
      ...base,
      slug: "pinned-low",
      name: "Pinned Model",
      blendedPerMtok: 6,
      intelligenceIndex: 40,
    };

    // Place all three at identical coordinates so only the highest-priority label fits
    const plotted: PlottedPoint[] = [
      { point: lowPoint, xVal: 5, yVal: 45, sx: 200, sy: 200 },
      { point: highFrontierPoint, xVal: 2, yVal: 75, sx: 200, sy: 200 },
    ];
    const bounds = { left: 50, right: 600, top: 20, bottom: 380 };

    const labels = selectVisibleLabels(
      plotted,
      new Set(["low-score", "high-score"]),
      bounds,
      { frontier: new Set(["high-score"]) },
    );
    expect(labels.has("high-score")).toBe(true);
    expect(labels.has("low-score")).toBe(false);

    const pinnedLabels = selectVisibleLabels(
      [...plotted, { point: pinnedLowPoint, xVal: 6, yVal: 40, sx: 200, sy: 200 }],
      new Set(["low-score", "high-score", "pinned-low"]),
      bounds,
      { pinned: new Set(["pinned-low"]), frontier: new Set(["high-score"]) },
    );
    expect(pinnedLabels.has("pinned-low")).toBe(true);
    expect(pinnedLabels.has("high-score")).toBe(false);
  });

  it("normalizeSeedDataset omits scraped AA scores, seed-reported-notes, fabricated dates, and hardcoded text modalities", () => {
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), "seed-models.json"), "utf8"));
    const dataset = normalizeSeedDataset(raw);

    expect(dataset.benchmarks.some((b) => b.slug === "seed-reported-notes")).toBe(false);
    for (const model of dataset.models) {
      expect(model.scores).toEqual([]);
      expect(model.releasedAt).toBeNull();
      expect(model.modalitiesIn).toEqual([]);
      expect(model.modalitiesOut).toEqual([]);
    }
  });

  it("getChangelogData marks static fallback source honestly when DB is unconfigured", async () => {
    delete process.env.DATABASE_URL;
    const result = await getChangelogData();
    expect(result.source).toBe("fallback");
    expect(result.items.length).toBeGreaterThan(0);

    expect(resolveChangelogKindFilter("price")).toBe("price");
    expect(resolveChangelogKindFilter("RELEASE")).toBe("release");
    expect(resolveChangelogKindFilter("deprecation")).toBe("deprecation");
    expect(resolveChangelogKindFilter("invalid")).toBe("all");
    expect(resolveChangelogKindFilter(undefined)).toBe("all");
  });

  it("glossary removes stale GPT-6 and false version-mixing claims", () => {
    const allText = GLOSSARY_TERMS.map((t) => `${t.short} ${t.detail} ${t.example}`).join(" ");
    expect(allText).not.toContain("GPT-6");
    expect(allText).not.toContain("never mixes index versions");
  });
});
