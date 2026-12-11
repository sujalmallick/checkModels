import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { and, eq } from "drizzle-orm";
import { createDbClient, type DbClient } from "@/lib/db";
import {
  benchmarks,
  companies,
  modelUseCases,
  models,
  prices,
  scores,
  sources,
  useCases,
} from "@/lib/db/schema";
import { seedDatasetSchema, type SeedDataset, type SourceSeed } from "@/lib/validation/seed";

function toNumericString(value: number | null): string | null {
  return value === null ? null : value.toString();
}

async function getOrCreateSource(db: DbClient, src: SourceSeed): Promise<number> {
  const existing = await db
    .select({ id: sources.id })
    .from(sources)
    .where(and(eq(sources.url, src.url), eq(sources.fetchedAt, src.fetchedAt)))
    .limit(1);

  if (existing[0]) {
    return existing[0].id;
  }

  const inserted = await db
    .insert(sources)
    .values({
      url: src.url,
      publisher: src.publisher,
      title: src.title,
      fetchedAt: src.fetchedAt,
    })
    .returning({ id: sources.id });

  const row = inserted[0];
  if (!row) {
    throw new Error(`Failed to insert source: ${src.url}`);
  }
  return row.id;
}

export async function seedDatabase(db: DbClient, rawData: unknown): Promise<void> {
  const parsed: SeedDataset = seedDatasetSchema.parse(rawData);

  const companyIdBySlug = new Map<string, number>();
  for (const company of parsed.companies) {
    const [row] = await db
      .insert(companies)
      .values({
        slug: company.slug,
        name: company.name,
        website: company.website,
        blurb: company.blurb,
        sortOrder: company.sortOrder,
      })
      .onConflictDoUpdate({
        target: companies.slug,
        set: {
          name: company.name,
          website: company.website,
          blurb: company.blurb,
          sortOrder: company.sortOrder,
        },
      })
      .returning({ id: companies.id });

    if (!row) throw new Error(`Failed to upsert company: ${company.slug}`);
    companyIdBySlug.set(company.slug, row.id);
  }

  const benchmarkIdBySlug = new Map<string, number>();
  for (const bench of parsed.benchmarks) {
    const [row] = await db
      .insert(benchmarks)
      .values({
        slug: bench.slug,
        name: bench.name,
        publisher: bench.publisher,
        kind: bench.kind,
        url: bench.url,
        description: bench.description,
      })
      .onConflictDoUpdate({
        target: benchmarks.slug,
        set: {
          name: bench.name,
          publisher: bench.publisher,
          kind: bench.kind,
          url: bench.url,
          description: bench.description,
        },
      })
      .returning({ id: benchmarks.id });

    if (!row) throw new Error(`Failed to upsert benchmark: ${bench.slug}`);
    benchmarkIdBySlug.set(bench.slug, row.id);
  }

  const useCaseIdBySlug = new Map<string, number>();
  for (const uc of parsed.useCases) {
    const [row] = await db
      .insert(useCases)
      .values({
        slug: uc.slug,
        title: uc.title,
        summary: uc.summary,
      })
      .onConflictDoUpdate({
        target: useCases.slug,
        set: {
          title: uc.title,
          summary: uc.summary,
        },
      })
      .returning({ id: useCases.id });

    if (!row) throw new Error(`Failed to upsert use case: ${uc.slug}`);
    useCaseIdBySlug.set(uc.slug, row.id);
  }

  for (const model of parsed.models) {
    const companyId = companyIdBySlug.get(model.companySlug);
    if (!companyId) {
      throw new Error(`Unknown companySlug "${model.companySlug}" for model "${model.slug}"`);
    }

    const [modelRow] = await db
      .insert(models)
      .values({
        companyId,
        slug: model.slug,
        name: model.name,
        family: model.family,
        apiId: model.apiId,
        tier: model.tier,
        modalitiesIn: model.modalitiesIn,
        modalitiesOut: model.modalitiesOut,
        contextTokens: model.contextTokens,
        maxOutputTokens: model.maxOutputTokens,
        openWeights: model.openWeights,
        license: model.license,
        releasedAt: model.releasedAt,
        status: model.status,
        bestFor: model.bestFor,
        description: model.description,
      })
      .onConflictDoUpdate({
        target: models.slug,
        set: {
          companyId,
          name: model.name,
          family: model.family,
          apiId: model.apiId,
          tier: model.tier,
          modalitiesIn: model.modalitiesIn,
          modalitiesOut: model.modalitiesOut,
          contextTokens: model.contextTokens,
          maxOutputTokens: model.maxOutputTokens,
          openWeights: model.openWeights,
          license: model.license,
          releasedAt: model.releasedAt,
          status: model.status,
          bestFor: model.bestFor,
          description: model.description,
        },
      })
      .returning({ id: models.id });

    if (!modelRow) throw new Error(`Failed to upsert model: ${model.slug}`);

    for (const price of model.prices) {
      const sourceId = await getOrCreateSource(db, price.source);
      const existingPrice = await db
        .select({ id: prices.id })
        .from(prices)
        .where(
          and(
            eq(prices.modelId, modelRow.id),
            eq(prices.effectiveFrom, price.effectiveFrom),
            eq(prices.sourceId, sourceId),
          ),
        )
        .limit(1);

      if (!existingPrice[0]) {
        await db.insert(prices).values({
          modelId: modelRow.id,
          inputPerMtok: toNumericString(price.inputPerMtok),
          outputPerMtok: toNumericString(price.outputPerMtok),
          cachedInputPerMtok: toNumericString(price.cachedInputPerMtok),
          batchDiscountPct: toNumericString(price.batchDiscountPct),
          notes: price.notes,
          conflictNote: price.conflictNote,
          isPreferred: price.isPreferred,
          effectiveFrom: price.effectiveFrom,
          effectiveTo: price.effectiveTo,
          sourceId,
        });
      }
    }

    for (const score of model.scores) {
      const benchmarkId = benchmarkIdBySlug.get(score.benchmarkSlug);
      if (!benchmarkId) {
        throw new Error(`Unknown benchmarkSlug "${score.benchmarkSlug}" for model "${model.slug}"`);
      }
      const sourceId = await getOrCreateSource(db, score.source);
      const existingScore = await db
        .select({ id: scores.id })
        .from(scores)
        .where(
          and(
            eq(scores.modelId, modelRow.id),
            eq(scores.benchmarkId, benchmarkId),
            eq(scores.measuredAt, score.measuredAt),
            eq(scores.sourceId, sourceId),
          ),
        )
        .limit(1);

      if (!existingScore[0]) {
        await db.insert(scores).values({
          modelId: modelRow.id,
          benchmarkId,
          valueText: score.valueText,
          valueNum: toNumericString(score.valueNum),
          unit: score.unit,
          harness: score.harness,
          conflictNote: score.conflictNote,
          isPreferred: score.isPreferred,
          measuredAt: score.measuredAt,
          sourceId,
        });
      }
    }

    for (const muc of model.useCases) {
      const useCaseId = useCaseIdBySlug.get(muc.useCaseSlug);
      if (!useCaseId) {
        throw new Error(`Unknown useCaseSlug "${muc.useCaseSlug}" for model "${model.slug}"`);
      }

      await db
        .insert(modelUseCases)
        .values({
          modelId: modelRow.id,
          useCaseId,
          rationale: muc.rationale,
          sortOrder: muc.sortOrder,
        })
        .onConflictDoUpdate({
          target: [modelUseCases.modelId, modelUseCases.useCaseId],
          set: {
            rationale: muc.rationale,
            sortOrder: muc.sortOrder,
          },
        });
    }
  }
}

async function main() {
  const seedPath = resolve(process.cwd(), "seed", "seed-models.json");
  let rawText: string;
  try {
    rawText = await readFile(seedPath, "utf8");
  } catch {
    console.error(`Seed file not found at ${seedPath}. Add seed/seed-models.json and retry.`);
    process.exit(1);
  }

  const rawJson: unknown = JSON.parse(rawText);
  const { db, client } = createDbClient();
  try {
    await seedDatabase(db, rawJson);
    console.log("Database seeded successfully.");
  } finally {
    await client.end();
  }
}

const isMainModule =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("seed.ts");

if (isMainModule) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
