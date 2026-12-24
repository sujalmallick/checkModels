export interface MemoryEstimateTier {
  id: "q4" | "q8" | "fp16";
  label: string;
  gb: number;
  fit: string;
}

function describeHardwareFit(gb: number): string {
  if (gb <= 12) return "16 GB laptop";
  if (gb <= 22) return "24 GB GPU / Mac";
  if (gb <= 44) return "48 GB Mac / GPU";
  if (gb <= 84) return "64–96 GB Studio";
  if (gb <= 160) return "192 GB / dual GPU";
  return "Multi-GPU server";
}

/**
 * Estimates rough memory (weights + ~2 GB runtime overhead) to run an open-weights model locally.
 * Returns null when parameter count is unpublished or invalid.
 */
export function estimateLocalMemory(parameterCountB: number | null): MemoryEstimateTier[] | null {
  if (parameterCountB === null || !Number.isFinite(parameterCountB) || parameterCountB <= 0) {
    return null;
  }

  const overheadGb = 2;
  const tiers: Array<{ id: "q4" | "q8" | "fp16"; label: string; bytesPerParam: number }> = [
    { id: "q4", label: "4-bit", bytesPerParam: 0.5 },
    { id: "q8", label: "8-bit", bytesPerParam: 1 },
    { id: "fp16", label: "16-bit", bytesPerParam: 2 },
  ];

  return tiers.map((tier) => {
    const gb = Math.max(1, Math.ceil(parameterCountB * tier.bytesPerParam + overheadGb));
    return {
      id: tier.id,
      label: tier.label,
      gb,
      fit: describeHardwareFit(gb),
    };
  });
}
