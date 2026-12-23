import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { normalizeSeedDataset } from "../scripts/seed";

describe("F6: duplicate company merge (alibaba-qwen -> qwen)", () => {
  it("configures a 308 permanent redirect from /c/alibaba-qwen to /c/qwen", async () => {
    const redirects = await nextConfig.redirects?.();
    expect(redirects).toBeDefined();
    const match = redirects?.find(
      (r) => r.source === "/c/alibaba-qwen" && r.destination === "/c/qwen",
    );
    expect(match).toBeDefined();
    expect((match as { statusCode?: number }).statusCode).toBe(308);
  });

  it("normalizes alibaba-qwen to qwen during seed normalization so no orphaned company is created", () => {
    const normalized = normalizeSeedDataset({
      asOf: "2026-11-21",
      companies: [
        {
          slug: "alibaba-qwen",
          name: "Alibaba Qwen",
          sortOrder: 7,
          models: [
            {
              name: "Qwen4-Max",
              apiId: "qwen4-max",
              contextLabel: "1M",
              priceInPerMTok: 1.5,
              priceOutPerMTok: 4.5,
            },
          ],
        },
      ],
    });

    expect(normalized.companies.some((c) => c.slug === "alibaba-qwen")).toBe(false);
    expect(normalized.companies.some((c) => c.slug === "qwen")).toBe(true);
    expect(normalized.models[0]?.companySlug).toBe("qwen");
  });
});
