/**
 * Explicit, idempotent merge of seed vs OpenRouter duplicate model rows.
 *
 * Default is --dry-run. Nothing is written unless the owner passes --apply.
 * This script is not run on deploy.
 *
 * Usage:
 *   tsx scripts/merge-duplicate-models.ts
 *   tsx scripts/merge-duplicate-models.ts --apply
 */
import { and, eq, isNull } from "drizzle-orm";
import { createWriteDbClient } from "@/lib/db";
import { auditLog, companies, models, prices, scores } from "@/lib/db/schema";
import { groupDuplicateModels, pickCanonicalDuplicate } from "@/lib/merge-duplicates";
import { isMergedModelStatus, mergedStatusFor } from "@/lib/model-identity";

async function main() {
  const apply = process.argv.includes("--apply");
  const dbUrl = (process.env.DATABASE_WRITE_URL ?? process.env.DATABASE_URL)?.trim();
  if (!dbUrl || dbUrl.includes("replace-with")) {
    throw new Error("DATABASE_WRITE_URL or DATABASE_URL is required.");
  }

  const { db, client } = createWriteDbClient(process.env.DATABASE_WRITE_URL?.trim() || dbUrl);
  try {
    const rows = await db
      .select({
        id: models.id,
        slug: models.slug,
        name: models.name,
        apiId: models.apiId,
        status: models.status,
        companyId: models.companyId,
        contextTokens: models.contextTokens,
        maxOutputTokens: models.maxOutputTokens,
        description: models.description,
        license: models.license,
        family: models.family,
        bestFor: models.bestFor,
        releasedAt: models.releasedAt,
        openWeights: models.openWeights,
        companySlug: companies.slug,
        companyName: companies.name,
      })
      .from(models)
      .innerJoin(companies, eq(models.companyId, companies.id));

    const activePrices = await db
      .select({
        modelId: prices.modelId,
        inputPerMtok: prices.inputPerMtok,
        outputPerMtok: prices.outputPerMtok,
        cachedInputPerMtok: prices.cachedInputPerMtok,
      })
      .from(prices)
      .where(isNull(prices.effectiveTo));
    const priceByModelId = new Map(activePrices.map((p) => [p.modelId, p]));

    const candidates = rows.map((row) => {
      const price = priceByModelId.get(row.id);
      return {
        ...row,
        inputPerMtok: price?.inputPerMtok != null ? Number(price.inputPerMtok) : null,
        outputPerMtok: price?.outputPerMtok != null ? Number(price.outputPerMtok) : null,
        cachedInputPerMtok:
          price?.cachedInputPerMtok != null ? Number(price.cachedInputPerMtok) : null,
      };
    });

    const groups = groupDuplicateModels(candidates);
    if (groups.length === 0) {
      console.log("No duplicate model groups found.");
      return;
    }

    console.log(`${apply ? "APPLY" : "DRY RUN"}: ${groups.length} duplicate group(s)`);
    for (const group of groups) {
      const canonical = pickCanonicalDuplicate(group);
      const duplicates = group.filter((m) => m.id !== canonical.id);
      console.log(
        `- keep ${canonical.slug} (${canonical.apiId ?? "no api id"}); merge ${duplicates
          .map((d) => d.slug)
          .join(", ")}`,
      );
      if (!apply) continue;

      await db.transaction(async (tx) => {
        const canonicalRow = rows.find((r) => r.id === canonical.id)!;
        for (const duplicate of duplicates) {
          const dupRow = rows.find((r) => r.id === duplicate.id)!;
          if (isMergedModelStatus(dupRow.status)) continue;

          const patch: Partial<typeof models.$inferInsert> = {};
          if (canonicalRow.contextTokens === null && dupRow.contextTokens !== null) {
            patch.contextTokens = dupRow.contextTokens;
          }
          if (canonicalRow.maxOutputTokens === null && dupRow.maxOutputTokens !== null) {
            patch.maxOutputTokens = dupRow.maxOutputTokens;
          }
          if (!canonicalRow.description?.trim() && dupRow.description?.trim()) {
            patch.description = dupRow.description;
          }
          if (!canonicalRow.license && dupRow.license) patch.license = dupRow.license;
          if (!canonicalRow.family && dupRow.family) patch.family = dupRow.family;
          if (!canonicalRow.bestFor && dupRow.bestFor) patch.bestFor = dupRow.bestFor;
          if (!canonicalRow.releasedAt && dupRow.releasedAt) patch.releasedAt = dupRow.releasedAt;
          if (Object.keys(patch).length > 0) {
            await tx.update(models).set(patch).where(eq(models.id, canonical.id));
            Object.assign(canonicalRow, patch);
          }

          const canonicalScores = await tx
            .select({ benchmarkId: scores.benchmarkId })
            .from(scores)
            .where(and(eq(scores.modelId, canonical.id), eq(scores.isPreferred, true)));
          const have = new Set(canonicalScores.map((s) => s.benchmarkId));
          const dupScores = await tx
            .select()
            .from(scores)
            .where(and(eq(scores.modelId, duplicate.id), eq(scores.isPreferred, true)));
          for (const score of dupScores) {
            if (have.has(score.benchmarkId)) continue;
            await tx.insert(scores).values({
              modelId: canonical.id,
              benchmarkId: score.benchmarkId,
              valueText: score.valueText,
              valueNum: score.valueNum,
              unit: score.unit,
              harness: score.harness,
              conflictNote: score.conflictNote,
              isPreferred: true,
              measuredAt: score.measuredAt,
              sourceId: score.sourceId,
            });
            have.add(score.benchmarkId);
          }

          await tx
            .update(models)
            .set({ status: mergedStatusFor(canonical.slug) })
            .where(eq(models.id, duplicate.id));

          await tx.insert(auditLog).values({
            actorGithubId: "local-cli",
            action: "merge_duplicate_model",
            targetType: "model",
            targetId: duplicate.slug,
            details: {
              canonicalSlug: canonical.slug,
              duplicateSlug: duplicate.slug,
              canonicalId: canonical.id,
              duplicateId: duplicate.id,
            },
          });
        }
      });
    }

    if (!apply) {
      console.log(
        "Re-run with --apply to write these merges. Public pages hide merged rows after apply.",
      );
    } else {
      console.log("Merge complete. Old slugs redirect to the kept canonical model.");
    }
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
