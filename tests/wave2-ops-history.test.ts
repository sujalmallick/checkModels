import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getModelHistory } from "@/app/api/v1/models/[slug]/history/route";
import { AdminRollbackSchema, POST as postRollback } from "@/app/api/admin/rollback/route";
import * as adminAuth from "@/lib/auth/admin";
import * as repo from "@/lib/data/repository";
import * as dbModule from "@/lib/db";
import { rollbackPublishSnapshot, RollbackError } from "@/lib/db/rollback";
import { auditLog, changelog, companies, models, prices, publishSnapshots } from "@/lib/db/schema";

const originalEnv = { ...process.env };

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("Wave 2: /api/admin/rollback & snapshot reversal", () => {
  it("blocks unauthenticated (401), cross-origin (403), and invalid payloads (400)", async () => {
    vi.spyOn(adminAuth, "getAdminSession").mockResolvedValueOnce(null);
    const res401 = await postRollback(
      new Request("http://localhost:3000/api/admin/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId: 1 }),
      }),
    );
    expect(res401.status).toBe(401);
    expect(res401.headers.get("Cache-Control")).toBe("no-store");

    vi.spyOn(adminAuth, "getAdminSession").mockResolvedValue({
      githubId: "12345678",
      login: "owner",
      exp: Date.now() + 60_000,
    });
    vi.spyOn(adminAuth, "isValidSameOrigin").mockReturnValueOnce(false);
    const res403 = await postRollback(
      new Request("http://localhost:3000/api/admin/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId: 1 }),
      }),
    );
    expect(res403.status).toBe(403);

    vi.spyOn(adminAuth, "isValidSameOrigin").mockReturnValue(true);
    const res400 = await postRollback(
      new Request("http://localhost:3000/api/admin/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ snapshotId: 2_147_483_648 }),
      }),
    );
    expect(res400.status).toBe(400);

    expect(AdminRollbackSchema.safeParse({ snapshotId: 42, reason: "bad price" }).success).toBe(
      true,
    );
    expect(AdminRollbackSchema.safeParse({ snapshotId: 0 }).success).toBe(false);
    expect(AdminRollbackSchema.safeParse({ snapshotId: 1, extra: true }).success).toBe(false);
  });

  it("returns 409 on double-rollback and superseded price, and closes new price before restoring old", async () => {
    const ops: string[] = [];

    // Already rolled back -> 409
    const dbAlreadyRolledBack = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          update: () => ({
            set: () => ({
              where: () => ({ returning: async () => [] }),
            }),
          }),
          select: () => ({
            from: () => ({
              where: () => ({
                limit: async () => [{ id: 10, rolledBackAt: new Date() }],
              }),
            }),
          }),
        }),
    };
    await expect(
      rollbackPublishSnapshot({
        snapshotId: 10,
        actorGithubId: "12345678",
        dbOverride: dbAlreadyRolledBack as never,
      }),
    ).rejects.toThrow(RollbackError);

    // Superseded price -> 409
    const dbSuperseded = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          update: () => ({
            set: () => ({
              where: () => ({
                returning: async () => [
                  {
                    id: 11,
                    modelId: 5,
                    previousPriceId: 100,
                    previousEffectiveTo: null,
                    newPriceId: 101,
                  },
                ],
              }),
            }),
          }),
          select: () => ({
            from: () => ({
              where: () => ({
                limit: async () => [{ id: 102 }], // newer active price
              }),
            }),
          }),
        }),
    };
    await expect(
      rollbackPublishSnapshot({
        snapshotId: 11,
        actorGithubId: "12345678",
        dbOverride: dbSuperseded as never,
      }),
    ).rejects.toThrow(/superseded/i);

    // Valid rollback closes newPriceId BEFORE restoring previousPriceId
    const dbValid = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          update: (table: unknown) => ({
            set: (vals: Record<string, unknown>) => ({
              where: () => {
                if (table === publishSnapshots) {
                  ops.push("claim_snapshot");
                  return {
                    returning: async () => [
                      {
                        id: 12,
                        modelId: 5,
                        previousPriceId: 100,
                        previousEffectiveTo: null,
                        newPriceId: 101,
                      },
                    ],
                  };
                }
                if (table === prices) {
                  ops.push(vals.effectiveTo === null ? "restore_old_price" : "close_new_price");
                }
                return Promise.resolve();
              },
            }),
          }),
          select: () => ({
            from: (table: unknown) => {
              if (table === prices) {
                return { where: () => ({ limit: async () => [{ id: 101 }] }) };
              }
              return {
                innerJoin: () => ({
                  where: () => ({
                    limit: async () => [
                      { slug: "test-model", name: "Test Model", companySlug: "openai" },
                    ],
                  }),
                }),
              };
            },
          }),
          insert: (table: unknown) => ({
            values: async () => {
              if (table === changelog) ops.push("insert_changelog");
              if (table === auditLog) ops.push("insert_audit");
            },
          }),
        }),
    };

    const res = await rollbackPublishSnapshot({
      snapshotId: 12,
      actorGithubId: "12345678",
      reason: "revert spike",
      dbOverride: dbValid as never,
    });
    expect(res.modelSlug).toBe("test-model");
    expect(ops).toEqual([
      "claim_snapshot",
      "close_new_price",
      "restore_old_price",
      "insert_changelog",
      "insert_audit",
    ]);
  });
});

describe("Wave 2: GET /api/v1/models/[slug]/history", () => {
  it("validates slug and query params (400) and returns 404 for unknown slug", async () => {
    delete process.env.DATABASE_URL;

    const badSlug = await getModelHistory(
      new Request("http://localhost:3000/api/v1/models/BAD_SLUG!/history", {
        headers: { "x-forwarded-for": "198.51.100.200" },
      }),
      { params: Promise.resolve({ slug: "BAD_SLUG!" }) },
    );
    expect(badSlug.status).toBe(400);

    const badLimit = await getModelHistory(
      new Request("http://localhost:3000/api/v1/models/claude-opus-5-5/history?limit=999", {
        headers: { "x-forwarded-for": "198.51.100.201" },
      }),
      { params: Promise.resolve({ slug: "claude-opus-5-5" }) },
    );
    expect(badLimit.status).toBe(400);

    const notFoundRes = await getModelHistory(
      new Request("http://localhost:3000/api/v1/models/does-not-exist-xyz/history", {
        headers: { "x-forwarded-for": "198.51.100.202" },
      }),
      { params: Promise.resolve({ slug: "does-not-exist-xyz" }) },
    );
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("strips Artificial Analysis scores and returns 503 on DB outage", async () => {
    process.env.DATABASE_URL = "postgresql://dev:dev@localhost:5432/checkmodels";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    // Simulate DB outage -> 503 with Retry-After
    vi.spyOn(dbModule, "createDbClient").mockReturnValue({
      db: {
        select: () => ({
          from: () => {
            const chain = {
              innerJoin: () => chain,
              where: () => chain,
              limit: async () => {
                throw new Error("connection refused");
              },
              then: (_res: unknown, rej: (e: Error) => void) =>
                Promise.reject(new Error("connection refused")).then(_res as never, rej),
            };
            return chain;
          },
        }),
      } as never,
      client: { end: async () => {} },
    });

    const res503 = await getModelHistory(
      new Request("http://localhost:3000/api/v1/models/claude-opus-5-5/history", {
        headers: { "x-forwarded-for": "198.51.100.203" },
      }),
      { params: Promise.resolve({ slug: "claude-opus-5-5" }) },
    );
    expect(res503.status).toBe(503);
    expect(res503.headers.get("Retry-After")).toBe("30");
    expect(res503.headers.get("Cache-Control")).toBe("no-store");

    // Simulate populated DB with AA rows + public LiveBench row
    vi.spyOn(repo, "getModel").mockResolvedValue({ slug: "claude-opus-5-5" } as never);
    vi.spyOn(dbModule, "createDbClient").mockReturnValue({
      db: {
        select: () => ({
          from: (table: unknown) => {
            if (table === models) {
              return {
                innerJoin: () => ({
                  where: () => ({
                    limit: async () => [
                      {
                        id: 1,
                        slug: "claude-opus-5-5",
                        name: "Claude Opus 5.5",
                        companySlug: "anthropic",
                        companyName: "Anthropic",
                      },
                    ],
                  }),
                }),
              };
            }
            if (table === prices) {
              return {
                innerJoin: () => ({
                  where: () => ({
                    orderBy: () => ({
                      limit: async () => [
                        {
                          id: 9,
                          effectiveFrom: new Date("2026-12-01T00:00:00Z"),
                          effectiveTo: null,
                          lastCheckedAt: new Date("2026-12-26T00:00:00Z"),
                          inputPerMtok: "4",
                          outputPerMtok: "20",
                          cachedInputPerMtok: "0.4",
                          sourceUrl: "https://openrouter.ai/api/v1/models",
                          sourcePublisher: "OpenRouter",
                        },
                      ],
                    }),
                  }),
                }),
              };
            }
            if (table === changelog) {
              return {
                where: () => ({
                  orderBy: () => ({
                    limit: async () => [
                      {
                        id: 1,
                        kind: "price",
                        summary: "Updated pricing",
                        happenedAt: new Date("2026-12-01T00:00:00Z"),
                      },
                      {
                        id: 2,
                        kind: "release",
                        summary: "Artificial Analysis note",
                        happenedAt: new Date("2026-12-01T00:00:00Z"),
                      },
                    ],
                  }),
                }),
              };
            }
            // scores table
            return {
              innerJoin: () => ({
                innerJoin: () => ({
                  where: () => ({
                    orderBy: () => ({
                      limit: async () => [
                        {
                          id: 1,
                          benchmarkSlug: "aa-intelligence-index",
                          benchmarkName: "AA Index",
                          publisher: "Artificial Analysis",
                          kind: "independent",
                          valueText: "72",
                          valueNum: "72",
                          unit: "index",
                          isPreferred: true,
                          measuredAt: new Date("2026-12-20T00:00:00Z"),
                          sourceUrl: "https://artificialanalysis.ai/models/test",
                        },
                        {
                          id: 2,
                          benchmarkSlug: "livebench-coding",
                          benchmarkName: "LiveBench Coding",
                          publisher: "LiveBench (Apache-2.0)",
                          kind: "independent",
                          valueText: "81.4",
                          valueNum: "81.4",
                          unit: "score (0-100)",
                          isPreferred: true,
                          measuredAt: new Date("2026-12-20T00:00:00Z"),
                          sourceUrl: "https://livebench.ai/",
                        },
                      ],
                    }),
                  }),
                }),
              }),
            };
          },
        }),
      } as never,
      client: { end: async () => {} },
    });

    const res200 = await getModelHistory(
      new Request("http://localhost:3000/api/v1/models/claude-opus-5-5/history", {
        headers: { "x-forwarded-for": "198.51.100.204" },
      }),
      { params: Promise.resolve({ slug: "claude-opus-5-5" }) },
    );
    expect(res200.status).toBe(200);
    const etag = res200.headers.get("ETag");
    expect(etag).toBeTruthy();

    const json = (await res200.json()) as {
      scores: Array<{ benchmarkSlug: string }>;
      events: Array<{ summary: string }>;
      prices: Array<{ lastCheckedAt: string | null }>;
    };
    expect(json.scores.map((s) => s.benchmarkSlug)).toEqual(["livebench-coding"]);
    expect(json.events.map((e) => e.summary)).toEqual(["Updated pricing"]);
    expect(json.prices[0]?.lastCheckedAt).toBe("2026-12-26T00:00:00.000Z");

    // 304 Not Modified when matching ETag
    const res304 = await getModelHistory(
      new Request("http://localhost:3000/api/v1/models/claude-opus-5-5/history", {
        headers: {
          "x-forwarded-for": "198.51.100.205",
          "if-none-match": etag ?? "",
        },
      }),
      { params: Promise.resolve({ slug: "claude-opus-5-5" }) },
    );
    expect(res304.status).toBe(304);
    void companies;
    errSpy.mockRestore();
  });
});
