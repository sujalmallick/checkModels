import { describe, expect, it } from "vitest";
import { estimateLocalMemory } from "@/lib/hardware-fit";

describe("estimateLocalMemory", () => {
  it("returns null for missing or invalid parameter counts", () => {
    expect(estimateLocalMemory(null)).toBeNull();
    expect(estimateLocalMemory(0)).toBeNull();
    expect(estimateLocalMemory(-8)).toBeNull();
    expect(estimateLocalMemory(Number.NaN)).toBeNull();
  });

  it("computes 4-bit, 8-bit, and 16-bit memory tiers with plain labels", () => {
    const tiers = estimateLocalMemory(32);
    expect(tiers).not.toBeNull();
    expect(tiers).toEqual([
      { id: "q4", label: "4-bit", gb: 18, fit: "24 GB GPU / Mac" },
      { id: "q8", label: "8-bit", gb: 34, fit: "48 GB Mac / GPU" },
      { id: "fp16", label: "16-bit", gb: 66, fit: "64–96 GB Studio" },
    ]);
  });
});
