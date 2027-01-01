/**
 * One-off idempotent changelog cleanup script.
 *
 * Default is --dry-run (prints exact changes without writing).
 * Pass --apply to delete no-op price rows, collapse same-day flip-flops,
 * relabel old "Auto-published new model" rows to "Added to directory",
 * and drop implausible deprecation entries whose sunset <= release date.
 *
 * Usage:
 *   tsx scripts/cleanup-changelog.ts
 *   tsx scripts/cleanup-changelog.ts --apply
 */
import { asc, eq, inArray } from "drizzle-orm";
import {
  extractDeprecationDateFromSummary,
  isNoOpPriceSummary,
  isPlausibleDeprecationDate,
  OLD_MODEL_RELEASE_THRESHOLD_DAYS,
  parsePriceDeltaFromSummary,
} from "@/lib/changelog";
import { createWriteDbClient } from "@/lib/db";
import { changelog, models } from "@/lib/db/schema";
import { formatPrice } from "@/lib/pricing";

async function main() {
  const apply = process.argv.includes("--apply");
  const writeUrl = (process.env.DATABASE_WRITE_URL ?? process.env.DATABASE_URL)?.trim();
  if (!writeUrl || writeUrl.includes("replace-with")) {
    throw new Error("DATABASE_WRITE_URL or DATABASE_URL is required.");
  }

  const { db, client } = createWriteDbClient(writeUrl);
  try {
    const rows = await db
      .select({
        id: changelog.id,
        modelId: changelog.modelId,
        kind: changelog.kind,
        summary: changelog.summary,
        happenedAt: changelog.happenedAt,
        modelSlug: models.slug,
        modelName: models.name,
        modelReleasedAt: models.releasedAt,
      })
      .from(changelog)
      .innerJoin(models, eq(changelog.modelId, models.id))
      .orderBy(asc(changelog.happenedAt), asc(changelog.id));

    const toDelete: number[] = [];
    const toUpdate: Array<{ id: number; summary: string }> = [];
    const priceByModelDay = new Map<string, typeof rows>();

    for (const row of rows) {
      const releasedIso = row.modelReleasedAt
        ? row.modelReleasedAt.toISOString().slice(0, 10)
        : null;
      const happenedIso = row.happenedAt.toISOString().slice(0, 10);

      if (row.kind === "price") {
        if (isNoOpPriceSummary(row.summary)) {
          console.log(`[DELETE no-op] #${row.id} ${row.modelSlug} ${happenedIso}: ${row.summary}`);
          toDelete.push(row.id);
          continue;
        }
        const key = `${row.modelId}::${happenedIso}`;
        const list = priceByModelDay.get(key) ?? [];
        list.push(row);
        priceByModelDay.set(key, list);
      } else if (row.kind === "release") {
        if (releasedIso && /auto-published new model|^new model:/i.test(row.summary)) {
          const ageDays = (Date.parse(happenedIso) - Date.parse(releasedIso)) / 86_400_000;
          if (Number.isFinite(ageDays) && ageDays > OLD_MODEL_RELEASE_THRESHOLD_DAYS) {
            const sourceMatch = row.summary.match(/\(([^()]+)\)\s*$/);
            const source =
              sourceMatch?.[1] && !/^\d{4}-\d{2}-\d{2}$/.test(sourceMatch[1])
                ? sourceMatch[1]
                : null;
            const meta = [`released ${releasedIso}`];
            if (source) meta.push(source);
            const nextSummary = `Added to directory: ${row.modelName} (${meta.join(", ")})`;
            if (nextSummary !== row.summary) {
              console.log(`[RELABEL old release] #${row.id} ${row.modelSlug}: ${nextSummary}`);
              toUpdate.push({ id: row.id, summary: nextSummary });
            }
          }
        }
      } else if (row.kind === "deprecation") {
        const depDate = extractDeprecationDateFromSummary(row.summary, null, releasedIso);
        if (depDate && !isPlausibleDeprecationDate(depDate, releasedIso)) {
          console.log(`[DELETE bad deprecation] #${row.id} ${row.modelSlug}: ${row.summary}`);
          toDelete.push(row.id);
        }
      }
    }

    for (const group of priceByModelDay.values()) {
      if (group.length <= 1) continue;
      const first = group[0]!;
      const last = group[group.length - 1]!;
      const firstDelta = parsePriceDeltaFromSummary(first.summary);
      const lastDelta = parsePriceDeltaFromSummary(last.summary);
      if (!firstDelta || !lastDelta) continue;

      if (
        firstDelta.prevInput === lastDelta.nextInput &&
        firstDelta.prevOutput === lastDelta.nextOutput
      ) {
        console.log(
          `[DELETE zero-net flip-flop x${group.length}] ${last.modelSlug} ${last.happenedAt.toISOString().slice(0, 10)}`,
        );
        for (const row of group) toDelete.push(row.id);
      } else {
        const sourceMatch = last.summary.match(/\(([^()]+)\)\s*$/);
        const sourceSuffix = sourceMatch?.[1] ? ` (${sourceMatch[1]})` : "";
        const netSummary = `Updated pricing for ${last.modelName}: ${formatPrice(firstDelta.prevInput)} / ${formatPrice(firstDelta.prevOutput)} → ${formatPrice(lastDelta.nextInput)} / ${formatPrice(lastDelta.nextOutput)}${sourceSuffix} (net of ${group.length} updates)`;
        console.log(
          `[COLLAPSE x${group.length}] keep #${last.id} ${last.modelSlug}: ${netSummary}`,
        );
        toUpdate.push({ id: last.id, summary: netSummary });
        for (const row of group.slice(0, -1)) toDelete.push(row.id);
      }
    }

    console.log(
      `${apply ? "APPLY" : "DRY RUN"} summary: ${toDelete.length} delete(s), ${toUpdate.length} update(s).`,
    );

    if (!apply) {
      console.log("Re-run with --apply to write these changes.");
      return;
    }

    await db.transaction(async (tx) => {
      for (const u of toUpdate) {
        await tx.update(changelog).set({ summary: u.summary }).where(eq(changelog.id, u.id));
      }
      if (toDelete.length > 0) {
        await tx.delete(changelog).where(inArray(changelog.id, toDelete));
      }
    });
    console.log("Changelog cleanup complete.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
