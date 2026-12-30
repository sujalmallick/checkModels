import { afterEach, describe, expect, it, vi } from "vitest";
import * as readBoundedModule from "@/lib/api/read-bounded-text";
import * as dbModule from "@/lib/db";
import { createWriteDbClient } from "@/lib/db";
import { recordSyncRun } from "@/lib/db/rollback";
import { getGitHubStars } from "@/lib/github/stars";
import { stripControlChars } from "@/lib/security/sanitize";
import { fetchJsonWithRetry } from "@/lib/sync/live-sync";
import { fetchLatestLiveBenchSnapshot } from "@/lib/sync/livebench-sync";
import { triggerRemoteRevalidate } from "@/lib/sync/remote-revalidate";

describe("stripControlChars C1 and bidi hardening", () => {
  it("strips ASCII control chars, C1 control chars, and Unicode bidi override/isolate chars", () => {
    const dirty =
      "gpt\u0000-4\u0080o\u009F\u202Aadmin\u202E\u2066user\u2069\u0007";
    expect(stripControlChars(dirty)).toBe("gpt-4oadminuser");
  });

  it("removes C1 and bidi characters while preserving normal text, newlines, tabs, and accented chars", () => {
    const input = "hello\u0085world\u009B!\n\t\u202Aabc\u202E\u2066def\u2069 café";
    expect(stripControlChars(input)).toBe("helloworld!\n\tabcdef café");
  });
});

describe("createWriteDbClient strict DATABASE_WRITE_URL", () => {
  const origWriteUrl = process.env.DATABASE_WRITE_URL;
  const origDbUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (origWriteUrl === undefined) delete process.env.DATABASE_WRITE_URL;
    else process.env.DATABASE_WRITE_URL = origWriteUrl;
    if (origDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = origDbUrl;
  });

  it("throws when DATABASE_WRITE_URL is missing even if DATABASE_URL is set", () => {
    delete process.env.DATABASE_WRITE_URL;
    process.env.DATABASE_URL = "postgresql://readonly:pass@localhost:5432/db";
    expect(() => createWriteDbClient()).toThrow(/DATABASE_WRITE_URL/);
  });

  it("throws when DATABASE_WRITE_URL is empty or a placeholder", () => {
    process.env.DATABASE_WRITE_URL = "   ";
    expect(() => createWriteDbClient()).toThrow(/DATABASE_WRITE_URL/);

    process.env.DATABASE_WRITE_URL = "postgresql://replace-with-user:pass@localhost:5432/db";
    expect(() => createWriteDbClient()).toThrow(/DATABASE_WRITE_URL/);
  });

  it("creates a write client when DATABASE_WRITE_URL is valid", () => {
    process.env.DATABASE_WRITE_URL = "postgresql://writer:pass@localhost:5432/db";
    const { db, client } = createWriteDbClient();
    expect(db).toBeDefined();
    expect(client).toBeDefined();
  });
});

describe("triggerRemoteRevalidate redirect blocking", () => {
  const origUrl = process.env.REVALIDATE_URL;
  const origSecret = process.env.REVALIDATE_SECRET;

  afterEach(() => {
    vi.restoreAllMocks();
    if (origUrl === undefined) delete process.env.REVALIDATE_URL;
    else process.env.REVALIDATE_URL = origUrl;
    if (origSecret === undefined) delete process.env.REVALIDATE_SECRET;
    else process.env.REVALIDATE_SECRET = origSecret;
  });

  it("sends redirect: 'manual' and treats 3xx responses as failure", async () => {
    process.env.REVALIDATE_URL = "https://example.com/api/revalidate";
    process.env.REVALIDATE_SECRET = "super-secret-token";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { Location: "https://evil.example/steal" },
      }),
    );

    const ok = await triggerRemoteRevalidate();
    expect(ok).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0]?.[1];
    expect(init?.redirect).toBe("manual");
  });

  it("returns true on 200 OK with redirect: 'manual'", async () => {
    process.env.REVALIDATE_URL = "https://example.com/api/revalidate";
    process.env.REVALIDATE_SECRET = "super-secret-token";

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ revalidated: true }), { status: 200 }));

    const ok = await triggerRemoteRevalidate();
    expect(ok).toBe(true);
    expect(fetchSpy.mock.calls[0]?.[1]?.redirect).toBe("manual");
  });
});

describe("bounded response streaming", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetchJsonWithRetry streams through readBoundedText and rejects oversized bodies without retrying", async () => {
    const spy = vi
      .spyOn(readBoundedModule, "readBoundedText")
      .mockResolvedValueOnce({ ok: false, reason: "too_large" });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('{"data":[]}', { status: 200 }));

    await expect(
      fetchJsonWithRetry(
        "https://openrouter.ai/api/v1/models",
        { Accept: "application/json" },
        { maxRetries: 2, retryDelayMs: 1, fetchImpl: fetchMock },
      ),
    ).rejects.toThrow(/exceeded max response size/i);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe("manual");
  });

  it("fetchLatestLiveBenchSnapshot streams responses through readBoundedText", async () => {
    const spy = vi.spyOn(readBoundedModule, "readBoundedText");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/contents/public")) {
        return new Response(JSON.stringify([{ name: "table_2025_01_01.csv" }]), { status: 200 });
      }
      if (url.includes("categories_")) {
        return new Response(JSON.stringify({ coding: ["coding"] }), { status: 200 });
      }
      return new Response("model,coding\ngpt-4o,80\n", { status: 200 });
    });

    const snapshot = await fetchLatestLiveBenchSnapshot();
    expect(snapshot.snapshotDate).toBe("2025-01-01");
    expect(spy).toHaveBeenCalledTimes(3);
    for (const call of fetchSpy.mock.calls) {
      expect(call[1]?.redirect).toBe("manual");
    }
  });

  it("getGitHubStars uses redirect: 'manual' on both fetches and streams through readBoundedText", async () => {
    const boundedSpy = vi.spyOn(readBoundedModule, "readBoundedText");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 302 }))
      .mockResolvedValueOnce(
        new Response('<html>"stargazersCount":42</html>', { status: 200 }),
      );

    const stars = await getGitHubStars();
    expect(stars).toBe(42);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0]?.[1]?.redirect).toBe("manual");
    expect(fetchSpy.mock.calls[1]?.[1]?.redirect).toBe("manual");
    expect(boundedSpy).toHaveBeenCalledTimes(1);
  });

  it("getGitHubStars returns null when HTML fallback body exceeds bounded limit", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response("<html>large</html>", { status: 200 }));
    vi.spyOn(readBoundedModule, "readBoundedText").mockResolvedValueOnce({
      ok: false,
      reason: "too_large",
    });

    const stars = await getGitHubStars();
    expect(stars).toBeNull();
  });
});

describe("recordSyncRun log scrubbing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scrubs secrets from errorMessage and warnings before inserting into sync_runs", async () => {
    const insertedValues: Array<Record<string, unknown>> = [];
    vi.spyOn(dbModule, "createWriteDbClient").mockReturnValue({
      db: {
        insert: () => ({
          values: async (vals: Record<string, unknown>) => {
            insertedValues.push(vals);
          },
        }),
      } as unknown as ReturnType<typeof dbModule.createWriteDbClient>["db"],
      client: { end: async () => {} },
    });

    await recordSyncRun({
      source: "openrouter",
      trigger: "cron",
      status: "failed",
      startedAt: new Date("2026-01-01T00:00:00Z"),
      finishedAt: new Date("2026-01-01T00:00:01Z"),
      warnings: ["Auth failed: Bearer secret-token-12345"],
      errorMessage: "DB error postgres://user:mySecretPass@db.example.com:5432/app",
    });

    expect(insertedValues).toHaveLength(1);
    expect(insertedValues[0]?.warnings).toEqual(["Auth failed: Bearer [REDACTED]"]);
    expect(insertedValues[0]?.errorMessage).toBe(
      "DB error postgres://user:[REDACTED]@db.example.com:5432/app",
    );
  });
});
