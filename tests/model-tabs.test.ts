import { describe, expect, it } from "vitest";
import {
  getNextModelTabIndex,
  MODEL_DETAIL_TABS,
  resolveModelTabId,
} from "@/lib/model-tabs";

describe("model detail tabs helpers", () => {
  it("lists all 6 tabs in the expected order", () => {
    expect(MODEL_DETAIL_TABS.map((t) => t.label)).toEqual([
      "Overview",
      "Specs",
      "Cost calculator",
      "API setup",
      "Price history",
      "Benchmarks",
    ]);
  });

  it("resolves tab ids, hashes, and legacy section heading anchors", () => {
    expect(resolveModelTabId("#overview")).toBe("overview");
    expect(resolveModelTabId("#specs-heading")).toBe("specs");
    expect(resolveModelTabId("cost-calculator")).toBe("cost-calculator");
    expect(resolveModelTabId("#cost-calculator-heading")).toBe("cost-calculator");
    expect(resolveModelTabId("#api-snippets-heading")).toBe("api-setup");
    expect(resolveModelTabId("#pricing-heading")).toBe("price-history");
    expect(resolveModelTabId("#benchmarks-heading")).toBe("benchmarks");
    expect(resolveModelTabId("#BENCHMARKS")).toBe("benchmarks");
    expect(resolveModelTabId("#unknown-section")).toBe("overview");
    expect(resolveModelTabId("")).toBe("overview");
    expect(resolveModelTabId(null)).toBe("overview");
  });

  it("computes keyboard navigation wraps and boundaries cleanly", () => {
    expect(getNextModelTabIndex(0, "ArrowRight")).toBe(1);
    expect(getNextModelTabIndex(5, "ArrowRight")).toBe(0);
    expect(getNextModelTabIndex(0, "ArrowLeft")).toBe(5);
    expect(getNextModelTabIndex(3, "Home")).toBe(0);
    expect(getNextModelTabIndex(1, "End")).toBe(5);
    expect(getNextModelTabIndex(2, "Enter")).toBeNull();
  });
});
