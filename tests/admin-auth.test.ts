import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_SESSION_COOKIE,
  createAdminSessionToken,
  getAdminAuthConfig,
  getAdminSession,
  isAdminSessionRevoked,
  isValidSameOrigin,
  revokeAdminSessionToken,
  verifyAdminSessionToken,
} from "@/lib/auth/admin";
import { POST as postLogout } from "@/app/api/auth/logout/route";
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

const { mockCookieGet } = vi.hoisted(() => ({
  mockCookieGet: vi.fn<(name: string) => { value: string } | undefined>(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const TEST_SECRET = "a".repeat(48);
const ADMIN_ID = "12345678";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  mockCookieGet.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

  it("signs and verifies admin session tokens with jti and rejects tampering, expiry, missing jti, or wrong user", () => {
    const token = createAdminSessionToken(ADMIN_ID, "owner", TEST_SECRET, 60_000);
    const token2 = createAdminSessionToken(ADMIN_ID, "owner", TEST_SECRET, 60_000);
    const verified = verifyAdminSessionToken(token, TEST_SECRET, ADMIN_ID);
    const verified2 = verifyAdminSessionToken(token2, TEST_SECRET, ADMIN_ID);
    expect(verified).toMatchObject({ githubId: ADMIN_ID, login: "owner" });
    expect(typeof verified?.jti).toBe("string");
    expect(verified?.jti?.length).toBeGreaterThan(0);
    expect(verified?.jti).not.toBe(verified2?.jti);

    // Missing jti rejected
    const noJtiEncoded = Buffer.from(
      JSON.stringify({ githubId: ADMIN_ID, login: "owner", exp: Date.now() + 60_000 }),
      "utf8",
    ).toString("base64url");
    const noJtiSig = createHmac("sha256", TEST_SECRET).update(noJtiEncoded).digest("base64url");
    expect(
      verifyAdminSessionToken(`${noJtiEncoded}.${noJtiSig}`, TEST_SECRET, ADMIN_ID),
    ).toBeNull();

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

  it("checks jti revocation in getAdminSession and revokes on POST /api/auth/logout", async () => {
    process.env.GITHUB_CLIENT_ID = "cid";
    process.env.GITHUB_CLIENT_SECRET = "csecret";
    process.env.ADMIN_GITHUB_ID = ADMIN_ID;
    process.env.SESSION_SECRET = TEST_SECRET;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;

    const token = createAdminSessionToken(ADMIN_ID, "owner", TEST_SECRET, 4 * 60 * 60 * 1000);
    const parsed = verifyAdminSessionToken(token, TEST_SECRET, ADMIN_ID);
    expect(parsed?.jti).toBeTruthy();

    mockCookieGet.mockImplementation((name) =>
      name === ADMIN_SESSION_COOKIE ? { value: token } : undefined,
    );

    // Graceful no-op when Upstash env vars are absent
    const sessionWithoutRedis = await getAdminSession();
    expect(sessionWithoutRedis?.jti).toBe(parsed?.jti);

    // With Upstash configured: not revoked -> returns session; revoked -> returns null
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "upstash-test-token";

    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify([{ result: null }]), { status: 200 }),
    );
    expect(await getAdminSession()).toMatchObject({ githubId: ADMIN_ID, jti: parsed?.jti });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify([{ result: "1" }]), { status: 200 }),
    );
    expect(await getAdminSession()).toBeNull();

    // Logout checks auth rate limit then revokes jti with TTL and clears session cookie
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{ result: 1 }]), { status: 200 }));
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify([{ result: "OK" }]), { status: 200 }),
    );
    const logoutRes = await postLogout(
      new Request("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      }),
    );
    expect(logoutRes.status).toBe(200);
    expect(await logoutRes.json()).toEqual({ ok: true, revoked: true });
    expect(logoutRes.headers.get("set-cookie")).toContain(`${ADMIN_SESSION_COOKIE}=`);
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");

    const revokeCall = fetchMock.mock.calls.find((call) => {
      const parsedBody = JSON.parse(String(call[1]?.body)) as string[][];
      return parsedBody[0]?.[0] === "SET";
    });
    expect(revokeCall).toBeDefined();
    const body = JSON.parse(String(revokeCall?.[1]?.body)) as string[][];
    const firstCmd = body[0];
    expect(firstCmd).toBeDefined();
    expect(firstCmd?.[0]).toBe("SET");
    expect(firstCmd?.[1]).toContain(parsed?.jti ?? "");
    expect(firstCmd?.[3]).toBe("EX");
    expect(Number(firstCmd?.[4])).toBeGreaterThan(0);
    expect(Number(firstCmd?.[4])).toBeLessThanOrEqual(4 * 60 * 60);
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

  it("enforces canonical configured origin allowlist in production", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.SITE_URL = "https://checkmodels.dev";
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.VERCEL_URL;

    const unconfiguredOrigin = new Request("https://evil.example/api/admin/sync", {
      method: "POST",
      headers: { host: "evil.example", origin: "https://evil.example" },
    });
    expect(isValidSameOrigin(unconfiguredOrigin)).toBe(false);

    const canonicalOrigin = new Request("https://checkmodels.dev/api/admin/sync", {
      method: "POST",
      headers: { host: "checkmodels.dev", origin: "https://checkmodels.dev" },
    });
    expect(isValidSameOrigin(canonicalOrigin)).toBe(true);
  });

  it("rejects hardcoded checkmodels.dev in production when not configured via env", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.SITE_URL = "https://app.example.com";
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.VERCEL_URL;

    const hardcodedOrigin = new Request("https://checkmodels.dev/api/admin/sync", {
      method: "POST",
      headers: { host: "checkmodels.dev", origin: "https://checkmodels.dev" },
    });
    expect(isValidSameOrigin(hardcodedOrigin)).toBe(false);

    const configuredOrigin = new Request("https://app.example.com/api/admin/sync", {
      method: "POST",
      headers: { host: "app.example.com", origin: "https://app.example.com" },
    });
    expect(isValidSameOrigin(configuredOrigin)).toBe(true);
  });

  it("returns boolean status from revokeAdminSessionToken and fails with 503 on logout in production when revocation fails", async () => {
    process.env.GITHUB_CLIENT_ID = "cid";
    process.env.GITHUB_CLIENT_SECRET = "csecret";
    process.env.ADMIN_GITHUB_ID = ADMIN_ID;
    process.env.SESSION_SECRET = TEST_SECRET;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;

    const token = createAdminSessionToken(ADMIN_ID, "owner", TEST_SECRET, 4 * 60 * 60 * 1000);
    const session = verifyAdminSessionToken(token, TEST_SECRET, ADMIN_ID)!;
    mockCookieGet.mockImplementation((name) =>
      name === ADMIN_SESSION_COOKIE ? { value: token } : undefined,
    );

    // Unconfigured Upstash -> returns true (no-op)
    expect(await revokeAdminSessionToken(session)).toBe(true);

    // Configured Upstash -> non-OK and thrown errors return false
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "upstash-test-token";
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    fetchMock.mockResolvedValueOnce(new Response("upstream error", { status: 500 }));
    expect(await revokeAdminSessionToken(session)).toBe(false);

    fetchMock.mockRejectedValueOnce(new Error("network down"));
    expect(await revokeAdminSessionToken(session)).toBe(false);

    // Non-production logout still returns 200 with revoked: false and clears cookie
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{ result: 1 }]), { status: 200 }));
    fetchMock.mockResolvedValueOnce(new Response("upstream error", { status: 500 }));
    const devLogoutRes = await postLogout(
      new Request("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      }),
    );
    expect(devLogoutRes.status).toBe(200);
    expect(await devLogoutRes.json()).toEqual({ ok: true, revoked: false });
    expect(devLogoutRes.headers.get("set-cookie")).toContain(`${ADMIN_SESSION_COOKIE}=`);
    expect(devLogoutRes.headers.get("set-cookie")).toContain("Max-Age=0");

    // Production logout returns 503 with revoked: false and still clears cookie
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.SITE_URL = "https://app.example.com";
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{ result: 1 }]), { status: 200 }));
    fetchMock.mockResolvedValueOnce(new Response("upstream error", { status: 500 }));
    const prodLogoutRes = await postLogout(
      new Request("https://app.example.com/api/auth/logout", {
        method: "POST",
        headers: { host: "app.example.com", origin: "https://app.example.com" },
      }),
    );
    expect(prodLogoutRes.status).toBe(503);
    expect(await prodLogoutRes.json()).toEqual({
      ok: false,
      revoked: false,
      error: "Session cookie cleared, but server-side revocation failed.",
    });
    expect(prodLogoutRes.headers.get("set-cookie")).toContain(`${ADMIN_SESSION_COOKIE}=`);
    expect(prodLogoutRes.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(errorSpy).toHaveBeenCalled();
  });

  it("logs once in production when Upstash revocation is unconfigured", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await isAdminSessionRevoked("test-jti-1")).toBe(false);
    expect(await isAdminSessionRevoked("test-jti-2")).toBe(false);

    const matchingCalls = errorSpy.mock.calls.filter((call) =>
      String(call[0]).includes("admin_session_revocation_unconfigured_in_production"),
    );
    expect(matchingCalls).toHaveLength(1);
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
    expect(AdminReviewActionSchema.safeParse({ action: "approve", kind: "invalid" }).success).toBe(
      false,
    );
    expect(AdminReviewActionSchema.safeParse({ action: "delete" }).success).toBe(false);
    expect(AdminReviewActionSchema.safeParse({ action: "approve", extra: "bad" }).success).toBe(
      false,
    );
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

    expect(AdminBatchActionSchema.safeParse({ action: "approve", ids: [1, 2] }).success).toBe(true);
    expect(
      AdminBatchActionSchema.safeParse({
        action: "approve",
        ids: Array.from({ length: 50 }, (_, i) => i + 1),
      }).success,
    ).toBe(true);
    expect(
      AdminBatchActionSchema.safeParse({
        action: "approve",
        ids: Array.from({ length: 51 }, (_, i) => i + 1),
      }).success,
    ).toBe(false);
    expect(AdminBatchActionSchema.safeParse({ action: "reject", ids: [] }).success).toBe(false);
    expect(AdminBatchActionSchema.safeParse({ action: "delete", ids: [1] }).success).toBe(false);
    expect(
      AdminBatchActionSchema.safeParse({ action: "approve", ids: [1], extra: true }).success,
    ).toBe(false);
  });
});
