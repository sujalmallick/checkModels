import { and, eq } from "drizzle-orm";
import { IMMEDIATE_REVALIDATE_PROFILE, MODELS_PUBLIC_TAG } from "@/lib/cache/tags";
import { createWriteDbClient } from "@/lib/db";
import { benchmarks, models, scores, sources } from "@/lib/db/schema";
import {
  deduplicateLiveBenchMatches,
  fetchLatestLiveBenchSnapshot,
  LIVEBENCH_PUBLISHER,
  LIVEBENCH_SOURCE_URL,
  matchLiveBenchModelSlug,
} from "@/lib/sync/livebench-sync";
import { revalidateTag } from "next/cache";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  const snapshot = await fetchLatestLiveBenchSnapshot();
  console.log(
    `Fetched LiveBench snapshot ${snapshot.snapshotDate}: ${snapshot.rows.length} rows, ${snapshot.categories.length} categories, ${snapshot.droppedValues} invalid cells dropped.`,
  );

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

    await db.transaction(async (tx) => {
      // Ensure LiveBench source exists
      const [existingSource] = await tx
        .select({ id: sources.id })
        .from(sources)
        .where(
          and(eq(sources.url, LIVEBENCH_SOURCE_URL), eq(sources.publisher, LIVEBENCH_PUBLISHER)),
        )
        .limit(1);

      let sourceId = existingSource?.id;
      if (!sourceId) {
        const [inserted] = await tx
          .insert(sources)
          .values({
            url: LIVEBENCH_SOURCE_URL,
            publisher: LIVEBENCH_PUBLISHER,
            title: `LiveBench public snapshot ${snapshot.snapshotDate} (Apache-2.0)`,
            fetchedAt: measuredAt,
          })
          .returning({ id: sources.id });
        sourceId = inserted!.id;
      }

      // Ensure category benchmarks exist
      const benchIdBySlug = new Map<string, number>();
      for (const cat of snapshot.categories) {
        const [existingBench] = await tx
          .select({ id: benchmarks.id })
          .from(benchmarks)
          .where(eq(benchmarks.slug, cat.slug))
          .limit(1);
        if (existingBench) {
          benchIdBySlug.set(cat.slug, existingBench.id);
        } else {
          const [inserted] = await tx
            .insert(benchmarks)
            .values({
              slug: cat.slug,
              name: `LiveBench · ${cat.label}`,
              publisher: LIVEBENCH_PUBLISHER,
              kind: "independent",
              url: LIVEBENCH_SOURCE_URL,
              description: cat.description,
            })
            .returning({ id: benchmarks.id });
          benchIdBySlug.set(cat.slug, inserted!.id);
        }
      }

      // Upsert preferred scores idempotently
      let written = 0;
      for (const row of matchedRows) {
        for (const [benchSlug, scoreVal] of Object.entries(row.scoresBySlug)) {
          const benchmarkId = benchIdBySlug.get(benchSlug);
          if (!benchmarkId) continue;

          const [existingScore] = await tx
            .select({ id: scores.id })
            .from(scores)
            .where(
              and(
                eq(scores.modelId, row.modelId),
                eq(scores.benchmarkId, benchmarkId),
                eq(scores.isPreferred, true),
              ),
            )
            .limit(1);

          if (existingScore) {
            await tx
              .update(scores)
              .set({
                valueNum: scoreVal.toFixed(2),
                valueText: `${scoreVal.toFixed(1)}`,
                unit: "score (0–100)",
                measuredAt,
                sourceId,
              })
              .where(eq(scores.id, existingScore.id));
          } else {
            await tx.insert(scores).values({
              modelId: row.modelId,
              benchmarkId,
              valueNum: scoreVal.toFixed(2),
              valueText: `${scoreVal.toFixed(1)}`,
              unit: "score (0–100)",
              isPreferred: true,
              measuredAt,
              sourceId,
            });
          }
          written += 1;
        }
      }
      console.log(`Upserted ${written} LiveBench category scores.`);
    });

    try {
      revalidateTag(MODELS_PUBLIC_TAG, IMMEDIATE_REVALIDATE_PROFILE);
    } catch {
      // No Next.js incremental cache when run via CLI
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("LiveBench sync failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
