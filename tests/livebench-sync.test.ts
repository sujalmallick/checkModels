import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LIVEBENCH_FALLBACK_DATE,
  deduplicateLiveBenchMatches,
  fetchLatestLiveBenchSnapshot,
  getLiveBenchEffortRank,
  matchLiveBenchModelSlug,
  normalizeLiveBenchModelKey,
  parseCsvLine,
  parseLiveBenchSnapshot,
} from "@/lib/sync/livebench-sync";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("LiveBench Apache-2.0 parser & matching", () => {
  it("parses RFC-4180 CSV lines with quoted fields and escaped quotes", () => {
    expect(parseCsvLine(`model-a,"12.5","80,0",91`)).toEqual(["model-a", "12.5", "80,0", "91"]);
    expect(parseCsvLine(`"model ""pro""",88.5`)).toEqual([`model "pro"`, "88.5"]);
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

  it("matches model names conservatively without colliding distinct versions or stripping -max", () => {
    const catalog = ["claude-opus-4-5", "claude-opus-4-6", "gpt-5-mini", "qwen3-max"];
    expect(normalizeLiveBenchModelKey("claude-opus-4-6-thinking-auto-high-effort")).toBe(
      "claude-opus-4-6",
    );
    expect(normalizeLiveBenchModelKey("qwen3-max-thinking")).toBe("qwen3-max");
    expect(matchLiveBenchModelSlug("claude-opus-4-6-thinking-auto-high-effort", catalog)).toBe(
      "claude-opus-4-6",
    );
    expect(matchLiveBenchModelSlug("claude-opus-4-7-xhigh-effort", catalog)).toBeNull();
    expect(matchLiveBenchModelSlug("gpt-5-mini-20260501", catalog)).toBe("gpt-5-mini");
    expect(matchLiveBenchModelSlug("qwen3-max-20260501", catalog)).toBe("qwen3-max");
  });

  it("deduplicates effort variants deterministically by picking highest effort regardless of order", () => {
    expect(getLiveBenchEffortRank("gpt-5.5-xhigh")).toBeGreaterThan(
      getLiveBenchEffortRank("gpt-5.5-high"),
    );
    expect(getLiveBenchEffortRank("gpt-5.5-high")).toBeGreaterThan(
      getLiveBenchEffortRank("gpt-5.5-medium"),
    );
    expect(getLiveBenchEffortRank("gpt-5.5-medium")).toBeGreaterThan(
      getLiveBenchEffortRank("gpt-5.5-low"),
    );
    expect(getLiveBenchEffortRank("gpt-5.5-low")).toBeGreaterThan(
      getLiveBenchEffortRank("gpt-5.5"),
    );

    const deduped = deduplicateLiveBenchMatches([
      { slug: "gpt-5-5", upstreamModel: "gpt-5.5-xhigh", score: 79.9 },
      { slug: "gpt-5-5", upstreamModel: "gpt-5.5-high", score: 77.2 },
      { slug: "gpt-5-5", upstreamModel: "gpt-5.5", score: 75.0 },
    ]);
    expect(deduped).toEqual([{ slug: "gpt-5-5", upstreamModel: "gpt-5.5-xhigh", score: 79.9 }]);
  });

  it("rejects malformed snapshot dates and CSVs missing the model column", () => {
    expect(() => parseLiveBenchSnapshot({ Coding: ["a"] }, "model,a\nx,1", "not-a-date")).toThrow(
      /Invalid LiveBench snapshot date/i,
    );
    expect(() => parseLiveBenchSnapshot({ Coding: ["a"] }, "name,a\nx,1", "2026_06_25")).toThrow(
      /missing required 'model' column/i,
    );
    expect(parseLiveBenchSnapshot({ Coding: ["a"] }, "model,a", "2026_06_25")).toEqual({
      snapshotDate: "2026-06-25",
      categories: [],
      rows: [],
      droppedValues: 0,
    });
  });

  it("retries transient 503 during snapshot discovery and selects latest dated table", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/contents/public")) {
        const callCount = fetchMock.mock.calls.filter((c) =>
          String(c[0]).includes("/contents/public"),
        ).length;
        if (callCount === 1) {
          return new Response("upstream unavailable", { status: 503 });
        }
        return new Response(
          JSON.stringify([{ name: "table_2026_01_01.csv" }, { name: "table_2026_07_15.csv" }]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("categories_2026_07_15.json")) {
        return new Response(JSON.stringify({ Coding: ["task_a"] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("table_2026_07_15.csv")) {
        return new Response("model,task_a\nmodel-x,88.4\n", {
          status: 200,
          headers: { "content-type": "text/csv" },
        });
      }
      return new Response("not found", { status: 404 });
    });

    const promise = fetchLatestLiveBenchSnapshot();
    await vi.runAllTimersAsync();
    const snap = await promise;

    expect(snap.snapshotDate).toBe("2026-07-15");
    expect(snap.usedFallbackDate).toBe(false);
    expect(snap.warnings).toEqual([]);
    expect(snap.rows).toHaveLength(1);
    expect(snap.rows[0]?.scoresBySlug["livebench-coding"]).toBe(88.4);
  });

  it("falls back to LIVEBENCH_FALLBACK_DATE with a warning when discovery has no dated CSVs", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/contents/public")) {
        return new Response(JSON.stringify([{ name: "README.md" }]), { status: 200 });
      }
      if (url.includes(`categories_${LIVEBENCH_FALLBACK_DATE}.json`)) {
        return new Response(JSON.stringify({ Coding: ["task_a"] }), { status: 200 });
      }
      if (url.includes(`table_${LIVEBENCH_FALLBACK_DATE}.csv`)) {
        return new Response("model,task_a\nmodel-y,64.2\n", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const snap = await fetchLatestLiveBenchSnapshot();
    expect(snap.usedFallbackDate).toBe(true);
    expect(snap.snapshotDate).toBe(LIVEBENCH_FALLBACK_DATE.replace(/_/g, "-"));
    expect(snap.warnings[0]).toMatch(/fell back/i);
  });

  it("rejects oversized responses and does not retry non-retryable 404 snapshot fetches", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/contents/public")) {
        return new Response(JSON.stringify([{ name: "table_2026_07_15.csv" }]), { status: 200 });
      }
      if (url.includes("categories_2026_07_15.json")) {
        return new Response("{}", {
          status: 200,
          headers: { "content-length": String(11 * 1024 * 1024) },
        });
      }
      return new Response("missing", { status: 404 });
    });

    await expect(fetchLatestLiveBenchSnapshot()).rejects.toThrow(/exceeded/i);

    fetchMock.mockClear();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/contents/public")) {
        return new Response(JSON.stringify([{ name: "table_2026_07_15.csv" }]), { status: 200 });
      }
      return new Response("missing", { status: 404 });
    });

    await expect(fetchLatestLiveBenchSnapshot()).rejects.toThrow(/failed \(404\)/i);
    // 1 discovery call + 1 categories 404 + 1 csv 404 (no retries)
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
