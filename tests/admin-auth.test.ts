import { afterEach, describe, expect, it } from "vitest";
import {
  createAdminSessionToken,
  getAdminAuthConfig,
  isValidSameOrigin,
  verifyAdminSessionToken,
} from "@/lib/auth/admin";
import { GET as listStaging } from "@/app/api/admin/staging/route";
import {
  AdminReviewActionSchema,
  POST as postStagingAction,
} from "@/app/api/admin/staging/[id]/route";
import {
  AdminBatchActionSchema,
  POST as postStagingBatch,
} from "@/app/api/admin/staging/batch/route";
import { POST as postAdminSync } from "@/app/api/admin/sync/route";

const TEST_SECRET = "a".repeat(48);
const ADMIN_ID = "12345678";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("Admin auth & security hardening", () => {
  it("fails closed when any OAuth/session env var is missing or invalid", () => {
    delete process.env.GITHUB_CLIENT_ID;
    delete process.env.GITHUB_CLIENT_SECRET;
    delete process.env.ADMIN_GITHUB_ID;
    delete process.env.SESSION_SECRET;
    expect(getAdminAuthConfig()).toBeNull();

    process.env.GITHUB_CLIENT_ID = "cid";
    process.env.GITHUB_CLIENT_SECRET = "csecret";
    process.env.ADMIN_GITHUB_ID = "not-a-number";
    process.env.SESSION_SECRET = TEST_SECRET;
    expect(getAdminAuthConfig()).toBeNull();

    process.env.ADMIN_GITHUB_ID = ADMIN_ID;
    process.env.SESSION_SECRET = "too-short";
    expect(getAdminAuthConfig()).toBeNull();

    process.env.SESSION_SECRET = TEST_SECRET;
    expect(getAdminAuthConfig()).not.toBeNull();
  });

  it("signs and verifies admin session tokens and rejects tampering, expiry, or wrong user", () => {
    const token = createAdminSessionToken(ADMIN_ID, "owner", TEST_SECRET, 60_000);
    const verified = verifyAdminSessionToken(token, TEST_SECRET, ADMIN_ID);
    expect(verified).toMatchObject({ githubId: ADMIN_ID, login: "owner" });

    // Tampered signature
    const [payload] = token.split(".");
    expect(verifyAdminSessionToken(`${payload}.tampered`, TEST_SECRET, ADMIN_ID)).toBeNull();

    // Wrong admin ID
    expect(verifyAdminSessionToken(token, TEST_SECRET, "99999999")).toBeNull();

    // Wrong secret
    expect(verifyAdminSessionToken(token, "b".repeat(48), ADMIN_ID)).toBeNull();

    // Expired
    const expired = createAdminSessionToken(ADMIN_ID, "owner", TEST_SECRET, -1000);
    expect(verifyAdminSessionToken(expired, TEST_SECRET, ADMIN_ID)).toBeNull();
  });

  it("validates same-origin headers for CSRF defense", () => {
    const same = new Request("http://localhost:3000/api/admin/staging/1", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    });
    expect(isValidSameOrigin(same)).toBe(true);

    const cross = new Request("http://localhost:3000/api/admin/staging/1", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "https://evil.example" },
    });
    expect(isValidSameOrigin(cross)).toBe(false);

    const missing = new Request("http://localhost:3000/api/admin/staging/1", {
      method: "POST",
      headers: { host: "localhost:3000" },
    });
    expect(isValidSameOrigin(missing)).toBe(false);
  });

  it("blocks logged-out requests to /api/admin/staging* with 401", async () => {
    const getRes = await listStaging(new Request("http://localhost:3000/api/admin/staging"));
    expect(getRes.status).toBe(401);
    expect(getRes.headers.get("Cache-Control")).toBe("no-store");

    const postRes = await postStagingAction(
      new Request("http://localhost:3000/api/admin/staging/1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      }),
      { params: Promise.resolve({ id: "1" }) },
    );
    expect(postRes.status).toBe(401);

    const syncRes = await postAdminSync(
      new Request("http://localhost:3000/api/admin/sync", { method: "POST" }),
    );
    expect(syncRes.status).toBe(401);
    expect(syncRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("validates review action payload strictly with Zod", () => {
    expect(
      AdminReviewActionSchema.safeParse({ action: "approve", kind: "reasoning", tier: "Pro" })
        .success,
    ).toBe(true);
    expect(
      AdminReviewActionSchema.safeParse({ action: "reject", reason: "Duplicate" }).success,
    ).toBe(true);
    expect(
      AdminReviewActionSchema.safeParse({ action: "approve", kind: "invalid" }).success,
    ).toBe(false);
    expect(
      AdminReviewActionSchema.safeParse({ action: "delete" }).success,
    ).toBe(false);
    expect(
      AdminReviewActionSchema.safeParse({ action: "approve", extra: "bad" }).success,
    ).toBe(false);
  });

  it("blocks logged-out batch requests with 401 and strictly validates batch payloads", async () => {
    const res = await postStagingBatch(
      new Request("http://localhost:3000/api/admin/staging/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve", ids: [1, 2] }),
      }),
    );
    expect(res.status).toBe(401);

    expect(
      AdminBatchActionSchema.safeParse({ action: "approve", ids: [1, 2] }).success,
    ).toBe(true);
    expect(
      AdminBatchActionSchema.safeParse({ action: "reject", ids: [] }).success,
    ).toBe(false);
    expect(
      AdminBatchActionSchema.safeParse({ action: "delete", ids: [1] }).success,
    ).toBe(false);
    expect(
      AdminBatchActionSchema.safeParse({ action: "approve", ids: [1], extra: true }).success,
    ).toBe(false);
  });
});
