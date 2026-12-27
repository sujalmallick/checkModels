import { and, eq, inArray, sql } from "drizzle-orm";
import { IMMEDIATE_REVALIDATE_PROFILE, MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { createWriteDbClient } from "@/lib/db";
import { recordSyncRun } from "@/lib/db/rollback";
import { benchmarks, models, scores, sources } from "@/lib/db/schema";
import { triggerRemoteRevalidate } from "@/lib/sync/remote-revalidate";
import {
  deduplicateLiveBenchMatches,
  fetchLatestLiveBenchSnapshot,
  LIVEBENCH_PUBLISHER,
  LIVEBENCH_SOURCE_URL,
  matchLiveBenchModelSlug,
} from "@/lib/sync/livebench-sync";
import { revalidateTag } from "next/cache";

const LIVEBENCH_SYNC_ADVISORY_LOCK_KEY = 724_910_385;
const dryRun = process.argv.includes("--dry-run");

async function main() {
  const startedAt = new Date();
  let snapshotDate: string | null = null;
  let droppedValues = 0;
  let warnings: string[] = [];
  try {
    const snapshot = await fetchLatestLiveBenchSnapshot();
    snapshotDate = snapshot.snapshotDate;
    droppedValues = snapshot.droppedValues;
    warnings = snapshot.warnings;
    for (const w of snapshot.warnings) {
      console.warn(`Warning: ${w}`);
    }
    console.log(
      `Fetched LiveBench snapshot ${snapshot.snapshotDate}: ${snapshot.rows.length} rows, ${snapshot.categories.length} categories, ${snapshot.droppedValues} invalid cells dropped.`,
    );

    if (snapshot.rows.length === 0) {
      throw new Error("LiveBench drift guard: fetched snapshot contained 0 valid rows.");
    }

    await runLiveBenchSync(snapshot, startedAt);
  } catch (err) {
    await recordSyncRun({
      source: "livebench",
      trigger: "cli",
      status: "failed",
      startedAt,
      finishedAt: new Date(),
      droppedRows: droppedValues,
      snapshotRef: snapshotDate,
      warnings,
      errorMessage: err instanceof Error ? err.message : String(err),
    }).catch(() => {
      // Best-effort ledger write when DB itself is unreachable
    });
    throw err;
  }
}

async function runLiveBenchSync(
  snapshot: Awaited<ReturnType<typeof fetchLatestLiveBenchSnapshot>>,
  startedAt: Date,
) {
  const { db, client } = createWriteDbClient();
  try {
    const dbModels = await db.select({ id: models.id, slug: models.slug }).from(models);
    const catalogSlugs = dbModels.map((m) => m.slug);
    const modelIdBySlug = new Map(dbModels.map((m) => [m.slug, m.id]));

    const rawMatched: Array<{
      modelId: number;
      slug: string;
      upstreamModel: string;
      scoresBySlug: Record<string, number>;
    }> = [];
    const unmatched: string[] = [];

    for (const row of snapshot.rows) {
      const matchedSlug = matchLiveBenchModelSlug(row.upstreamModel, catalogSlugs);
      if (!matchedSlug) {
        unmatched.push(row.upstreamModel);
        continue;
      }
      const modelId = modelIdBySlug.get(matchedSlug);
      if (!modelId) continue;
      rawMatched.push({
        modelId,
        slug: matchedSlug,
        upstreamModel: row.upstreamModel,
        scoresBySlug: row.scoresBySlug,
      });
    }

    const matchedRows = deduplicateLiveBenchMatches(rawMatched);
    console.log(
      `Matched ${matchedRows.length} unique models from ${rawMatched.length}/${snapshot.rows.length} rows (${unmatched.length} unmatched).`,
    );

    if (matchedRows.length === 0) {
      throw new Error(
        "LiveBench drift guard: 0 catalog models matched the upstream snapshot; aborting writes.",
      );
    }

    if (dryRun) {
      console.log("Dry run — no database writes performed.");
      if (matchedRows.length > 0) {
        console.log(
          "Sample matched:",
          matchedRows.slice(0, 5).map((r) => r.slug),
        );
      }
      return;
    }

    const measuredAt = new Date(`${snapshot.snapshotDate}T00:00:00.000Z`);

    let insertedCount = 0;
    await db.transaction(async (tx) => {
      const lockRes = await tx.execute(
        sql`SELECT pg_try_advisory_xact_lock(${LIVEBENCH_SYNC_ADVISORY_LOCK_KEY}) AS locked`,
      );
      const lockRows = Array.isArray(lockRes)
        ? lockRes
        : ((lockRes as { rows?: Array<{ locked?: boolean }> }).rows ?? []);
      if (lockRows[0]?.locked === false) {
        throw new Error("Another LiveBench sync is already running.");
      }

      // Ensure LiveBench source exists (race-safe)
      await tx
        .insert(sources)
        .values({
          url: LIVEBENCH_SOURCE_URL,
          publisher: LIVEBENCH_PUBLISHER,
          title: `LiveBench public snapshot ${snapshot.snapshotDate} (Apache-2.0)`,
          fetchedAt: measuredAt,
        })
        .onConflictDoNothing();

      const [existingSource] = await tx
        .select({ id: sources.id })
        .from(sources)
        .where(
          and(eq(sources.url, LIVEBENCH_SOURCE_URL), eq(sources.publisher, LIVEBENCH_PUBLISHER)),
        )
        .limit(1);
      if (!existingSource) {
        throw new Error("Failed to resolve LiveBench source row.");
      }
      const sourceId = existingSource.id;

      // Ensure category benchmarks exist (race-safe)
      const catSlugs = snapshot.categories.map((c) => c.slug);
      await tx
        .insert(benchmarks)
        .values(
          snapshot.categories.map((cat) => ({
            slug: cat.slug,
            name: `LiveBench · ${cat.label}`,
            publisher: LIVEBENCH_PUBLISHER,
            kind: "independent" as const,
            url: LIVEBENCH_SOURCE_URL,
            description: cat.description,
          })),
        )
        .onConflictDoNothing({ target: benchmarks.slug });

      const benchRows = await tx
        .select({ id: benchmarks.id, slug: benchmarks.slug })
        .from(benchmarks)
        .where(inArray(benchmarks.slug, catSlugs));
      const benchIdBySlug = new Map(benchRows.map((b) => [b.slug, b.id]));
      const benchIds = Array.from(benchIdBySlug.values());
      const modelIds = matchedRows.map((r) => r.modelId);

      // Batch-prefetch existing preferred scores (avoids N+1 queries)
      const existingScores =
        modelIds.length > 0 && benchIds.length > 0
          ? await tx
              .select({
                id: scores.id,
                modelId: scores.modelId,
                benchmarkId: scores.benchmarkId,
                valueNum: scores.valueNum,
                measuredAt: scores.measuredAt,
              })
              .from(scores)
              .where(
                and(
                  inArray(scores.modelId, modelIds),
                  inArray(scores.benchmarkId, benchIds),
                  eq(scores.isPreferred, true),
                ),
              )
          : [];

      const existingByKey = new Map<string, (typeof existingScores)[number]>();
      for (const s of existingScores) {
        existingByKey.set(`${s.modelId}:${s.benchmarkId}`, s);
      }

      const idsToSupersede: number[] = [];
      const rowsToInsert: Array<typeof scores.$inferInsert> = [];
      let unchanged = 0;

      // Preserve score history: flip old rows to isPreferred=false and insert new preferred rows
      for (const row of matchedRows) {
        for (const [benchSlug, scoreVal] of Object.entries(row.scoresBySlug)) {
          const benchmarkId = benchIdBySlug.get(benchSlug);
          if (!benchmarkId) continue;

          const formattedNum = scoreVal.toFixed(2);
          const existing = existingByKey.get(`${row.modelId}:${benchmarkId}`);
          if (existing) {
            const sameVal =
              existing.valueNum !== null && Number(existing.valueNum).toFixed(2) === formattedNum;
            const sameDate =
              existing.measuredAt.toISOString().slice(0, 10) === snapshot.snapshotDate;
            if (sameVal && sameDate) {
              unchanged += 1;
              continue;
            }
            idsToSupersede.push(existing.id);
          }

          rowsToInsert.push({
            modelId: row.modelId,
            benchmarkId,
            valueNum: formattedNum,
            valueText: `${scoreVal.toFixed(1)}`,
            unit: "score (0–100)",
            isPreferred: true,
            measuredAt,
            sourceId,
          });
        }
      }

      if (idsToSupersede.length > 0) {
        await tx
          .update(scores)
          .set({ isPreferred: false })
          .where(inArray(scores.id, idsToSupersede));
      }
      if (rowsToInsert.length > 0) {
        await tx.insert(scores).values(rowsToInsert);
      }
      insertedCount = rowsToInsert.length;
      console.log(
        `LiveBench sync complete: inserted ${rowsToInsert.length} scores (superseded ${idsToSupersede.length} prior preferred rows, ${unchanged} unchanged).`,
      );
    });

    await recordSyncRun({
      source: "livebench",
      trigger: "cli",
      status: snapshot.warnings.length > 0 ? "partial" : "succeeded",
      startedAt,
      finishedAt: new Date(),
      autoFilledSpecs: insertedCount,
      droppedRows: snapshot.droppedValues,
      unmatchedCount: unmatched.length,
      snapshotRef: snapshot.snapshotDate,
      warnings: snapshot.warnings,
    });

    try {
      revalidateTag(MODELS_PUBLIC_TAG, IMMEDIATE_REVALIDATE_PROFILE);
    } catch {
      // No Next.js incremental cache when run via CLI
    }
    await triggerRemoteRevalidate();
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("LiveBench sync failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
