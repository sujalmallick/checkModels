import { describe, expect, it } from "vitest";
import { sanitizePublicScores, stripAaNoteSegments } from "@/lib/api/models-payload";
import { isValidSameOrigin, resolveRequestOrigin } from "@/lib/auth/admin";
import {
  areNullablePricesEqual,
  isSafeAutoPriceChange,
  parseNullablePriceNumber,
} from "@/lib/sync/live-sync";
import {
  constantTimeEqualStrings,
  signWebhookPayload,
  verifyWebhookSignature,
} from "@/lib/sync/webhook";

describe("Phase 1 hardening & data integrity", () => {
  it("strips Artificial Analysis references from seed-reported-notes and AA URLs", () => {
    expect(
      stripAaNoteSegments(
        "SWE-bench Verified: 80% · Artificial Analysis Index: 65 at $26.54/task · GPQA: 78%",
      ),
    ).toBe("SWE-bench Verified: 80% · GPQA: 78%");
    expect(stripAaNoteSegments("Artificial Analysis Index 61 (#3)")).toBeNull();

    const sanitized = sanitizePublicScores([
      {
        benchmarkSlug: "seed-reported-notes",
        benchmarkName: "Reported Benchmarks",
        publisher: "Anthropic",
        kind: "lab",
        valueText: "SWE-bench: 80% · Artificial Analysis Index: 65",
        valueNum: null,
        unit: null,
        measuredAt: "2026-12-01",
        sourceUrl: "https://anthropic.com",
        glossaryNote: "",
      },
      {
        benchmarkSlug: "seed-reported-notes",
        benchmarkName: "Reported Benchmarks",
        publisher: "OpenAI",
        kind: "lab",
        valueText: "Artificial Analysis Index 62",
        valueNum: null,
        unit: null,
        measuredAt: "2026-12-01",
        sourceUrl: "https://openai.com",
        glossaryNote: "",
      },
      {
        benchmarkSlug: "custom-index",
        benchmarkName: "Custom Index",
        publisher: "Third Party",
        kind: "independent",
        valueText: "70",
        valueNum: 70,
        unit: "pts",
        measuredAt: "2026-12-01",
        sourceUrl: "https://artificialanalysis.ai/models/test",
        glossaryNote: "",
      },
    ]);

    expect(sanitized).toHaveLength(1);
    expect(sanitized[0]?.valueText).toBe("SWE-bench: 80%");
  });

  it("blocks partial price updates from wiping existing non-null prices to null", () => {
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8 },
        { inputPerMtok: 2, outputPerMtok: null },
      ),
    ).toBe(false);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8 },
        { inputPerMtok: null, outputPerMtok: 8 },
      ),
    ).toBe(false);
    expect(
      isSafeAutoPriceChange(
        { inputPerMtok: 2, outputPerMtok: 8 },
        { inputPerMtok: 1.5, outputPerMtok: 6 },
      ),
    ).toBe(true);
  });

  it("compares nullable prices safely without -1 sentinel or empty-string bugs", () => {
    expect(parseNullablePriceNumber("")).toBeNull();
    expect(parseNullablePriceNumber("   ")).toBeNull();
    expect(parseNullablePriceNumber("0")).toBe(0);
    expect(parseNullablePriceNumber(null)).toBeNull();
    expect(areNullablePricesEqual("", null)).toBe(true);
    expect(areNullablePricesEqual("", 0)).toBe(false);
    expect(areNullablePricesEqual("0.50", 0.5)).toBe(true);
    expect(areNullablePricesEqual(1.2, 1.3)).toBe(false);
  });

  it("enforces origin allowlist and scheme matching for CSRF / OAuth redirects", () => {
    const spoofed = new Request("http://localhost:3000/api/auth/github", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "evil.example",
      },
    });
    expect(resolveRequestOrigin(spoofed)).toBe("http://localhost:3000");

    const schemeDowngrade = new Request("https://checkmodels.dev/api/admin/staging/1", {
      method: "POST",
      headers: {
        host: "checkmodels.dev",
        origin: "http://checkmodels.dev",
      },
    });
    expect(isValidSameOrigin(schemeDowngrade)).toBe(false);
  });

  it("rejects placeholder webhook secrets and verifies constant-time equality", () => {
    const nowSec = 1_700_000_000;
    const rawBody = JSON.stringify({ event: "sync.trigger", source: "all" });
    const sig = signWebhookPayload("replace-with-real-secret", nowSec, rawBody);
    expect(
      verifyWebhookSignature({
        secret: "replace-with-real-secret",
        signatureHeader: sig,
        timestampHeader: String(nowSec),
        rawBody,
        nowMs: nowSec * 1000,
      }).ok,
    ).toBe(false);
    expect(constantTimeEqualStrings("abc", "abc")).toBe(true);
    expect(constantTimeEqualStrings("abc", "abcd")).toBe(false);
  });
});
