import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPANIES, MODELS } from "@/lib/data/models";
import {
  auditLog,
  benchmarks,
  models,
  prices,
  scores,
  sources,
  stagingChanges,
} from "@/lib/db/schema";

const mocks = vi.hoisted(() => ({
  txUpdateCalls: [] as Array<{ table: unknown; values: Record<string, unknown> }>,
  txInsertCalls: [] as Array<{ table: unknown; values: Record<string, unknown> }>,
  stagedRow: null as Record<string, unknown> | null,
  existingBenchmarks: [] as Array<{ id: number }>,
  existingModels: [] as Array<{ id: number }>,
  listPendingByEntity: [] as Array<{ entity: string; pendingCount: number }>,
  listStagedByDay: [] as Array<{ day: string; stagedCount: number }>,
  listAuditByDay: [] as Array<{
    day: string;
    approvedCount: number;
    rejectedCount: number;
    autoPublishedModelsCount?: number;
    autoUpdatedPricesCount?: number;
  }>,
  listSelectedStaged: [] as Array<{ selectedStagedCount: number }>,
  listSelectedAudit: [] as Array<{
    selectedManualApprovedCount: number;
    selectedRejectedCount: number;
    selectedAutoPublishedModelsCount: number;
    selectedAutoUpdatedPricesCount: number;
  }>,
  listRows: [] as Array<Record<string, unknown>>,
  listRecentAudit: [] as Array<Record<string, unknown>>,
  repoCompanies: [] as typeof COMPANIES,
  repoModels: [] as typeof MODELS,
  repoModelsByCompany: [] as typeof MODELS,
  repoGetModelImpl: null as ((slug: string) => Promise<(typeof MODELS)[number] | null>) | null,
  ogImages: [] as Array<{ element: unknown; options: unknown }>,
}));

vi.mock("@neondatabase/serverless", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@neondatabase/serverless")>();
  class MockPool {
    async end() {}
  }
  return {
    ...actual,
    Pool: MockPool,
    neon: () => (() => Promise.resolve([])) as unknown as ReturnType<typeof actual.neon>,
  };
});

vi.mock("drizzle-orm/neon-serverless", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm/neon-serverless")>();
  return {
    ...actual,
    drizzle: () => ({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const makeLimit = (rows: unknown[]) => ({
          limit: async () => rows,
        });
        const tx = {
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                if (table === stagingChanges) {
                  return makeLimit(mocks.stagedRow ? [mocks.stagedRow] : []);
                }
                if (table === sources) {
                  return makeLimit([{ id: 10 }]);
                }
                if (table === benchmarks) {
                  return makeLimit(mocks.existingBenchmarks);
                }
                if (table === models) {
                  return makeLimit(mocks.existingModels);
                }
                return makeLimit([]);
              },
            }),
          }),
          update: (table: unknown) => ({
            set: (values: Record<string, unknown>) => ({
              where: () => {
                mocks.txUpdateCalls.push({ table, values });
                const returning = async () => {
                  if (table === stagingChanges) {
                    if (mocks.stagedRow && mocks.stagedRow.state === "pending") {
                      return [mocks.stagedRow];
                    }
                    return [];
                  }
                  return [];
                };
                return Object.assign(Promise.resolve([]), { returning });
              },
            }),
          }),
          insert: (table: unknown) => ({
            values: (values: Record<string, unknown>) => {
              mocks.txInsertCalls.push({ table, values });
              const returningId = table === benchmarks ? 88 : 101;
              const ret = {
                onConflictDoNothing: async () => {
                  if (table === benchmarks) {
                    mocks.existingBenchmarks = [{ id: returningId }];
                  }
                  return [];
                },
                returning: async () => [{ id: returningId }],
              };
              return Object.assign(Promise.resolve(ret), ret);
            },
          }),
        };
        return fn(tx);
      },
    }),
  };
});

vi.mock("drizzle-orm/neon-http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm/neon-http")>();
  return {
    ...actual,
    drizzle: () => ({
      select: (selection?: Record<string, unknown>) => ({
        from: (table: unknown) => {
          const resolveResult = () => {
            if (table === stagingChanges) {
              if (selection && "pendingCount" in selection) return mocks.listPendingByEntity;
              if (selection && "stagedCount" in selection) return mocks.listStagedByDay;
              if (selection && "selectedStagedCount" in selection) return mocks.listSelectedStaged;
              return mocks.listRows;
            }
            if (table === auditLog) {
              if (selection && "approvedCount" in selection) return mocks.listAuditByDay;
              if (selection && "selectedManualApprovedCount" in selection) {
                return mocks.listSelectedAudit;
              }
              return mocks.listRecentAudit;
            }
            if (table === models) return [];
            if (table === prices) return [];
            return [];
          };

          const chain = {
            where: () => chain,
            orderBy: () => chain,
            groupBy: async () => resolveResult(),
            limit: async () => resolveResult(),
            then: (resolve: (value: unknown[]) => unknown) =>
              Promise.resolve(resolveResult()).then(resolve),
          };
          return chain;
        },
      }),
    }),
  };
});

vi.mock("@/lib/data/repository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/data/repository")>();
  return {
    ...actual,
    getCompanies: async () => mocks.repoCompanies,
    getModels: async () => mocks.repoModels,
    getModelsByCompany: async () => mocks.repoModelsByCompany,
    getModel: async (slug: string) =>
      mocks.repoGetModelImpl
        ? mocks.repoGetModelImpl(slug)
        : (mocks.repoModels.find((m) => m.slug === slug) ?? null),
  };
});

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/compare",
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/og", () => ({
  ImageResponse: class MockImageResponse {
    constructor(element: unknown, options: unknown) {
      mocks.ogImages.push({ element, options });
    }
  },
}));

import BenchmarksPage from "@/app/benchmarks/page";
import CompanyPage from "@/app/c/[company]/page";
import ComparePage from "@/app/compare/page";
import ErrorPage from "@/app/error";
import OpenGraphImage from "@/app/m/[model]/opengraph-image";
import { AdminAnalyticsBar } from "@/components/admin/AdminAnalyticsBar";
import {
  approveStagedChange,
  listStagedChanges,
  StagingReviewError,
} from "@/lib/db/staging-review";

describe("Batch 2 backend, JSON-LD, OG & staging review", () => {
  const prevWriteUrl = process.env.DATABASE_WRITE_URL;

  beforeEach(() => {
    process.env.DATABASE_WRITE_URL = "postgresql://user:pass@localhost:5432/test";
    mocks.txUpdateCalls = [];
    mocks.txInsertCalls = [];
    mocks.stagedRow = null;
    mocks.existingBenchmarks = [];
    mocks.existingModels = [];
    mocks.listPendingByEntity = [];
    mocks.listStagedByDay = [];
    mocks.listAuditByDay = [];
    mocks.listSelectedStaged = [];
    mocks.listSelectedAudit = [];
    mocks.listRows = [];
    mocks.listRecentAudit = [];
    mocks.repoCompanies = [...COMPANIES];
    mocks.repoModels = [...MODELS];
    mocks.repoModelsByCompany = MODELS.filter((m) => m.companySlug === "openai");
    mocks.repoGetModelImpl = null;
    mocks.ogImages = [];
  });

  afterEach(() => {
    if (prevWriteUrl === undefined) delete process.env.DATABASE_WRITE_URL;
    else process.env.DATABASE_WRITE_URL = prevWriteUrl;
  });

  it("approves flat score payload: creates missing benchmark, retires prior preferred score, and inserts new preferred score", async () => {
    mocks.existingBenchmarks = [];
    mocks.stagedRow = {
      id: 77,
      entity: "score",
      entityId: 15,
      state: "pending",
      payload: {
        slug: "claude-sonnet-4",
        name: "Claude Sonnet 4",
        benchmarkSlug: "swe-bench-verified",
        benchmarkName: "SWE-bench Verified",
        benchmarkKind: "independent",
        valueText: "72.7%",
        valueNum: 72.7,
        unit: "%",
        harness: "mini-swe-agent",
        measuredAt: "2026-12-20T00:00:00.000Z",
        sourceUrl: "https://www.swebench.com/",
        sourcePublisher: "SWE-bench",
      },
    };

    await approveStagedChange({ id: 77, actorGithubId: "admin-1" });

    const insertedBench = mocks.txInsertCalls.find((c) => c.table === benchmarks);
    expect(insertedBench).toBeDefined();
    expect(insertedBench?.values.slug).toBe("swe-bench-verified");
    expect(insertedBench?.values.name).toBe("SWE-bench Verified");
    expect(insertedBench?.values.kind).toBe("independent");
    expect(insertedBench?.values.publisher).toBe("SWE-bench");

    const retiredScore = mocks.txUpdateCalls.find((c) => c.table === scores);
    expect(retiredScore?.values.isPreferred).toBe(false);

    const insertedScore = mocks.txInsertCalls.find((c) => c.table === scores);
    expect(insertedScore).toBeDefined();
    expect(insertedScore?.values.modelId).toBe(15);
    expect(insertedScore?.values.benchmarkId).toBe(88);
    expect(insertedScore?.values.valueText).toBe("72.7%");
    expect(insertedScore?.values.valueNum).toBe("72.7");
    expect(insertedScore?.values.unit).toBe("%");
    expect(insertedScore?.values.harness).toBe("mini-swe-agent");
    expect(insertedScore?.values.isPreferred).toBe(true);
    expect(insertedScore?.values.sourceId).toBe(10);

    const approvedUpdate = mocks.txUpdateCalls.find((c) => c.table === stagingChanges);
    expect(approvedUpdate?.values.state).toBe("approved");

    const auditEntry = mocks.txInsertCalls.find((c) => c.table === auditLog);
    expect(auditEntry?.values.action).toBe("approve");
    expect(auditEntry?.values.targetId).toBe("77");
  });

  it("reuses existing benchmark and supports text-only flat score & slug-based model lookup", async () => {
    mocks.existingBenchmarks = [{ id: 55 }];
    mocks.existingModels = [{ id: 22 }];
    mocks.stagedRow = {
      id: 78,
      entity: "score",
      entityId: null,
      state: "pending",
      payload: {
        slug: "gpt-5",
        benchmarkSlug: "gpqa-diamond",
        benchmarkKind: "lab",
        valueText: "Pass",
        sourceUrl: "https://openai.com/index/gpt-5",
        sourcePublisher: "OpenAI",
      },
    };

    await approveStagedChange({ id: 78, actorGithubId: "admin-2" });

    expect(mocks.txInsertCalls.some((c) => c.table === benchmarks)).toBe(false);
    const insertedScore = mocks.txInsertCalls.find((c) => c.table === scores);
    expect(insertedScore?.values.modelId).toBe(22);
    expect(insertedScore?.values.benchmarkId).toBe(55);
    expect(insertedScore?.values.valueText).toBe("Pass");
    expect(insertedScore?.values.valueNum).toBeNull();
    expect(insertedScore?.values.isPreferred).toBe(true);
  });

  it("rejects malformed flat score payload missing valueText and valueNum with 400", async () => {
    mocks.stagedRow = {
      id: 79,
      entity: "score",
      entityId: 15,
      state: "pending",
      payload: {
        slug: "claude-sonnet-4",
        benchmarkSlug: "swe-bench-verified",
      },
    };

    await expect(approveStagedChange({ id: 79, actorGithubId: "admin-1" })).rejects.toThrowError(
      StagingReviewError,
    );
    expect(mocks.txInsertCalls.some((c) => c.table === scores)).toBe(false);
  });

  it("computes accurate staging analytics past 1,000 rows via SQL aggregates", async () => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayKey = yesterday.toISOString().slice(0, 10);

    mocks.listPendingByEntity = [
      { entity: "model", pendingCount: 1250 },
      { entity: "price", pendingCount: 420 },
      { entity: "score", pendingCount: 180 },
    ];
    mocks.listStagedByDay = [
      { day: yesterdayKey, stagedCount: 900 },
      { day: todayKey, stagedCount: 1500 },
    ];
    mocks.listAuditByDay = [
      {
        day: yesterdayKey,
        approvedCount: 800,
        rejectedCount: 25,
        autoPublishedModelsCount: 4,
        autoUpdatedPricesCount: 11,
      },
      {
        day: todayKey,
        approvedCount: 1120,
        rejectedCount: 35,
        autoPublishedModelsCount: 8,
        autoUpdatedPricesCount: 14,
      },
    ];
    mocks.listSelectedStaged = [{ selectedStagedCount: 1500 }];
    mocks.listSelectedAudit = [
      {
        selectedManualApprovedCount: 1120,
        selectedRejectedCount: 35,
        selectedAutoPublishedModelsCount: 8,
        selectedAutoUpdatedPricesCount: 14,
      },
    ];

    const result = await listStagedChanges("pending");

    expect(result.analytics.today).toEqual({
      came: 1500,
      approved: 1120,
      rejected: 35,
      pendingTotal: 1850,
      publishedTotal: 1142,
      autoPublishedModels: 8,
      autoUpdatedPrices: 14,
    });
    expect(result.analytics.byEntity).toEqual({
      model: 1250,
      price: 420,
      score: 180,
    });
    expect(result.analytics.dailySeries).toHaveLength(7);
    const todayPoint = result.analytics.dailySeries.find((d) => d.date === todayKey);
    expect(todayPoint).toMatchObject({
      date: todayKey,
      staged: 1500,
      approved: 1120,
      rejected: 35,
      published: 1142,
      autoPublished: 22,
    });
    expect(result.analytics.selectedDay).toMatchObject({
      date: todayKey,
      staged: 1500,
      publishedTotal: 1142,
      autoPublishedModels: 8,
      autoUpdatedPrices: 14,
      manualApproved: 1120,
      rejected: 35,
    });
  });

  it("queries SQL counts for an explicit selectedDate outside the 7-day window", async () => {
    mocks.listSelectedStaged = [{ selectedStagedCount: 12 }];
    mocks.listSelectedAudit = [
      {
        selectedManualApprovedCount: 3,
        selectedRejectedCount: 2,
        selectedAutoPublishedModelsCount: 5,
        selectedAutoUpdatedPricesCount: 7,
      },
    ];

    const result = await listStagedChanges("pending", "2026-12-01");

    expect(result.analytics.selectedDay).toEqual({
      date: "2026-12-01",
      label: "Dec 1",
      staged: 12,
      publishedTotal: 15,
      autoPublishedModels: 5,
      autoUpdatedPrices: 7,
      manualApproved: 3,
      rejected: 2,
    });

    const barHtml = renderToStaticMarkup(
      AdminAnalyticsBar({
        analytics: result.analytics,
        selectedDate: "2026-12-01",
        onDateChange: () => {},
      }),
    );
    expect(barHtml).toContain("Published today");
    expect(barHtml).toContain("Published on day");
    expect(barHtml).toContain('type="date"');
    expect(barHtml).toContain("Auto Models");
    expect(barHtml).toContain("Auto Prices");
    expect(barHtml).toContain("Manual Approved");
    expect(barHtml).toContain("Total Published");
    expect(barHtml).toContain("2026-12-01");
  });

  it("escapes JSON-LD safely against </script> XSS on company, compare, and benchmarks pages", async () => {
    mocks.repoCompanies = [
      {
        ...COMPANIES[0]!,
        slug: "openai",
        name: 'OpenAI </script><script>alert("xss")</script>&Co',
      },
    ];
    mocks.repoModelsByCompany = MODELS.filter((m) => m.companySlug === "openai");

    const companyEl = await CompanyPage({ params: Promise.resolve({ company: "openai" }) });
    const companyHtml = renderToStaticMarkup(companyEl);
    const companyScriptMatch = companyHtml.match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
    );
    expect(companyScriptMatch).not.toBeNull();
    expect(companyScriptMatch?.[1]).toContain("\\u003c/script\\u003e");
    expect(companyScriptMatch?.[1]).toContain("\\u0026Co");
    expect(companyScriptMatch?.[1]).not.toContain("<script>");

    const compareEl = await ComparePage();
    const compareHtml = renderToStaticMarkup(compareEl);
    expect(compareHtml).toContain('<script type="application/ld+json">');
    expect(compareHtml).not.toContain('</script><script>alert("xss")</script>');

    const benchmarksEl = await BenchmarksPage();
    const benchmarksHtml = renderToStaticMarkup(benchmarksEl);
    expect(benchmarksHtml).toContain('<script type="application/ld+json">');
  });

  it("uses dynamic getModel for OpenGraph image and returns 503 no-store on DB error", async () => {
    const dbOnlyModel = {
      ...MODELS[0]!,
      slug: "dynamic-db-model",
      name: "Dynamic DB Model",
      companyName: "Dynamic Lab",
      bestFor: "Testing DB-backed OG cards",
    };
    mocks.repoGetModelImpl = async (slug) => (slug === "dynamic-db-model" ? dbOnlyModel : null);

    await OpenGraphImage({ params: Promise.resolve({ model: "dynamic-db-model" }) });
    expect(mocks.ogImages).toHaveLength(1);
    const okMarkup = renderToStaticMarkup(mocks.ogImages[0]!.element as React.ReactElement);
    expect(okMarkup).toContain("Dynamic DB Model");
    expect(okMarkup).toContain("Dynamic Lab");
    expect(okMarkup).toContain("#121211");
    expect(mocks.ogImages[0]!.options).toMatchObject({
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.repoGetModelImpl = async () => {
      throw new Error("Transient DB error");
    };
    const errorRes = await OpenGraphImage({
      params: Promise.resolve({ model: "dynamic-db-model" }),
    });
    expect(mocks.ogImages).toHaveLength(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("opengraph_get_model_failed"));
    errorSpy.mockRestore();
    expect(errorRes.status).toBe(503);
    expect(errorRes.headers.get("cache-control")).toBe("no-store");
  });

  it("renders accurate generic error boundary copy without blaming the database", () => {
    const html = renderToStaticMarkup(ErrorPage({ error: new Error("boom"), reset: () => {} }));
    expect(html).toContain(
      "Something went wrong while loading this page. Your request was safe, and you can try again in a moment.",
    );
    expect(html.toLowerCase()).not.toContain("database is temporarily unreachable");
  });
});
