import { describe, expect, it, vi } from "vitest";
import { handlePublicModelsRequest } from "@/lib/api/public-json-response";

describe("F1: database failure handling", () => {
  it("returns 503 with Retry-After and standard error shape when DB is unreachable", async () => {
    const prevUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://invalid:invalid@127.0.0.1:59999/nope";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const req = new Request("http://localhost:3000/api/v1/models", {
        headers: { "x-forwarded-for": "198.51.100.99" },
      });
      const res = await handlePublicModelsRequest(req, {});
      expect(res.status).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("30");
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      expect(body.error?.code).toBe("service_unavailable");
      expect(body.error?.message).toMatch(/unavailable/i);
    } finally {
      errorSpy.mockRestore();
      process.env.DATABASE_URL = prevUrl;
    }
  });
});
