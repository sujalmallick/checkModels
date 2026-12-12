import { describe, expect, it } from "vitest";
import { assertSameOrigin, isAllowlistedGithubId, verifyAdminSession } from "@/lib/auth/guards";
import {
  approveStagingChange,
  rejectStagingChange,
  rollbackPublishSnapshot,
  StagingPricePayloadSchema,
} from "@/lib/admin/publish";
import {
  auditLog,
  changelog,
  companies,
  models,
  prices,
  publishSnapshots,
  stagingChanges,
} from "@/lib/db/schema";
import type { DbClient } from "@/lib/db";

describe("Phase 6 admin auth & CSRF", () => {
  it("enforces numeric single-user GitHub ID allowlist", () => {
    expect(isAllowlistedGithubId("12345", "12345")).toBe(true);
    expect(isAllowlistedGithubId(12345, "12345")).toBe(true);
    expect(isAllowlistedGithubId("99999", "12345")).toBe(false);
    expect(isAllowlistedGithubId("alice", "alice")).toBe(false);
    expect(isAllowlistedGithubId(null, "12345")).toBe(false);
  });

  it("returns 401 when unauthenticated and 403 when non-allowlisted", async () => {
    const prev = process.env.ADMIN_GITHUB_ALLOWLIST;
    process.env.ADMIN_GITHUB_ALLOWLIST = "424242";
    try {
      const unauth = await verifyAdminSession(async () => null);
      expect(unauth).toEqual({ ok: false, status: 401, message: "Authentication required." });

      const wrongUser = await verifyAdminSession(async () => ({ user: { githubId: "111111" } }));
      expect(wrongUser).toEqual({
        ok: false,
        status: 403,
        message: "Forbidden: GitHub ID not allowlisted.",
      });

      const okUser = await verifyAdminSession(async () => ({ user: { githubId: "424242" } }));
      expect(okUser).toEqual({ ok: true, githubId: "424242" });
    } finally {
      process.env.ADMIN_GITHUB_ALLOWLIST = prev;
    }
  });

  it("blocks cross-origin and missing-origin CSRF requests", () => {
    const same = new Request("https://checkmodels.dev/api/admin/staging", {
      method: "POST",
      headers: { origin: "https://checkmodels.dev" },
    });
    expect(assertSameOrigin(same)).toBe(true);

    const cross = new Request("https://checkmodels.dev/api/admin/staging", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    expect(assertSameOrigin(cross)).toBe(false);

    const missing = new Request("https://checkmodels.dev/api/admin/staging", {
      method: "POST",
    });
    expect(assertSameOrigin(missing)).toBe(false);
  });

  it("validates staging price payload strictly", () => {
    expect(
      StagingPricePayloadSchema.safeParse({
        modelId: 1,
        inputPerMtok: 2.5,
        outputPerMtok: 10,
      }).success,
    ).toBe(true);

    expect(
      StagingPricePayloadSchema.safeParse({
        modelId: 1,
        inputPerMtok: -1,
        outputPerMtok: 10,
      }).success,
    ).toBe(false);

    expect(
      StagingPricePayloadSchema.safeParse({
        modelId: 1,
        inputPerMtok: 2,
        outputPerMtok: 8,
        extra: "forbidden",
      }).success,
    ).toBe(false);
  });
});

function createMockAdminDb() {
  const inserted: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const updated: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const deleted: Array<{ table: unknown }> = [];

  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: async () => {
            if (table === stagingChanges) {
              return [
                {
                  id: 10,
                  entity: "price",
                  entityId: 1,
                  sourceId: 2,
                  state: "pending",
                  payload: { modelId: 1, inputPerMtok: 2, outputPerMtok: 8 },
                },
              ];
            }
            if (table === models) {
              return [{ id: 1, slug: "gpt-4-1", name: "GPT-4.1", companyId: 3 }];
            }
            if (table === companies) {
              return [{ slug: "openai" }];
            }
            if (table === prices) {
              return [
                {
                  id: 50,
                  modelId: 1,
                  inputPerMtok: "2.5",
                  outputPerMtok: "10",
                  effectiveTo: null,
                },
              ];
            }
            if (table === publishSnapshots) {
              return [
                {
                  id: 77,
                  modelId: 1,
                  previousPriceId: 50,
                  previousEffectiveTo: null,
                  newPriceId: 51,
                  changelogId: 88,
                  rolledBackAt: null,
                },
              ];
            }
            return [];
          },
        }),
      }),
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          updated.push({ table, values });
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserted.push({ table, values });
        const id =
          table === prices ? 51 : table === changelog ? 88 : table === publishSnapshots ? 77 : 99;
        return {
          returning: async () => [{ id }],
          then: (resolve: (v: unknown) => void) => resolve(undefined),
        };
      },
    }),
    delete: (table: unknown) => ({
      where: async () => {
        deleted.push({ table });
      },
    }),
  };

  const db = {
    transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as DbClient;

  return { db, inserted, updated, deleted };
}

describe("Phase 6 transactional publish, reject, and rollback", () => {
  it("approves staging change atomically with snapshot and audit log", async () => {
    const { db, inserted, updated } = createMockAdminDb();
    const res = await approveStagingChange(db, {
      stagingChangeId: 10,
      actorGithubId: "424242",
      skipRevalidate: true,
    });

    expect(res).toEqual({
      snapshotId: 77,
      newPriceId: 51,
      changelogId: 88,
      companySlug: "openai",
      modelSlug: "gpt-4-1",
    });
    expect(updated.some((u) => u.table === prices && u.values.effectiveTo instanceof Date)).toBe(
      true,
    );
    expect(updated.some((u) => u.table === stagingChanges && u.values.state === "approved")).toBe(
      true,
    );
    expect(inserted.some((i) => i.table === publishSnapshots)).toBe(true);
    expect(inserted.some((i) => i.table === auditLog && i.values.action === "approve")).toBe(true);
  });

  it("rejects staging change and records audit log", async () => {
    const { db, inserted, updated } = createMockAdminDb();
    const res = await rejectStagingChange(db, {
      stagingChangeId: 10,
      actorGithubId: "424242",
      reason: "Unverified source",
    });

    expect(res).toEqual({ stagingChangeId: 10, state: "rejected" });
    expect(updated.some((u) => u.table === stagingChanges && u.values.state === "rejected")).toBe(
      true,
    );
    expect(inserted.some((i) => i.table === auditLog && i.values.action === "reject")).toBe(true);
  });

  it("rolls back publish snapshot, restores prior price, and logs audit event", async () => {
    const { db, inserted, updated, deleted } = createMockAdminDb();
    const res = await rollbackPublishSnapshot(db, {
      snapshotId: 77,
      actorGithubId: "424242",
      skipRevalidate: true,
    });

    expect(res).toEqual({
      snapshotId: 77,
      modelSlug: "gpt-4-1",
      companySlug: "openai",
    });
    expect(updated.some((u) => u.table === prices && u.values.effectiveTo === null)).toBe(true);
    expect(deleted.some((d) => d.table === changelog)).toBe(true);
    expect(
      updated.some((u) => u.table === publishSnapshots && u.values.rolledBackBy === "424242"),
    ).toBe(true);
    expect(inserted.some((i) => i.table === auditLog && i.values.action === "rollback")).toBe(true);
  });
});
