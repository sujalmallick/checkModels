import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { and, eq, isNull } from "drizzle-orm";
import { COMPANIES, MODELS } from "@/lib/data/models";
import { createWriteDbClient, type DbClient } from "@/lib/db";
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
  await db
    .insert(sources)
    .values({
      url: src.url,
      publisher: src.publisher,
      title: src.title,
      fetchedAt: src.fetchedAt,
    })
    .onConflictDoNothing();

  const existing = await db
    .select({ id: sources.id })
    .from(sources)
    .where(and(eq(sources.url, src.url), eq(sources.publisher, src.publisher)))
    .limit(1);

  const row = existing[0];
  if (!row) {
    throw new Error(`Failed to resolve source: ${src.url} (${src.publisher})`);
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

    await db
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
      .onConflictDoNothing({ target: models.slug });

    const [modelRow] = await db
      .select({ id: models.id })
      .from(models)
      .where(eq(models.slug, model.slug))
      .limit(1);

    if (!modelRow) throw new Error(`Failed to resolve model: ${model.slug}`);

    for (const price of model.prices) {
      const sourceId = await getOrCreateSource(db, price.source);
      if (price.effectiveTo === null) {
        const [activePrice] = await db
          .select({ id: prices.id })
          .from(prices)
          .where(and(eq(prices.modelId, modelRow.id), isNull(prices.effectiveTo)))
          .limit(1);
        if (activePrice) continue;
      }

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
          lastCheckedAt: price.effectiveFrom,
          sourceId,
        });
      }
    }

    for (const score of model.scores) {
      const benchmarkId = benchmarkIdBySlug.get(score.benchmarkSlug);
      if (!benchmarkId) {
        throw new Error(`Unknown benchmarkSlug "${score.benchmarkSlug}" for model "${model.slug}"`);
      }
      if (score.isPreferred) {
        const [preferredScore] = await db
          .select({ id: scores.id })
          .from(scores)
          .where(
            and(
              eq(scores.modelId, modelRow.id),
              eq(scores.benchmarkId, benchmarkId),
              eq(scores.isPreferred, true),
            ),
          )
          .limit(1);
        if (preferredScore) continue;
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

function buildDatasetFromStaticCatalog(): SeedDataset {
  const benchmarkMap = new Map<string, SeedDataset["benchmarks"][number]>();
  for (const m of MODELS) {
    for (const s of m.scores) {
      if (!benchmarkMap.has(s.benchmarkSlug)) {
        benchmarkMap.set(s.benchmarkSlug, {
          slug: s.benchmarkSlug,
          name: s.benchmarkName,
          publisher: s.publisher,
          kind: s.kind,
          url: null,
          description: s.glossaryNote || null,
        });
      }
    }
  }

  return seedDatasetSchema.parse({
    companies: COMPANIES.map((c) => ({
      slug: c.slug,
      name: c.name,
      website: c.website,
      blurb: c.blurb || null,
      sortOrder: c.sortOrder,
    })),
    benchmarks: Array.from(benchmarkMap.values()),
    useCases: [],
    models: MODELS.map((m) => ({
      companySlug: m.companySlug,
      slug: m.slug,
      name: m.name,
      family: m.family || null,
      apiId: m.apiId,
      tier: m.tier || null,
      modalitiesIn: m.modalitiesIn,
      modalitiesOut: m.modalitiesOut,
      contextTokens: m.contextTokens,
      maxOutputTokens: m.maxOutputTokens,
      openWeights: m.openWeights,
      license: m.license,
      releasedAt: m.releasedAt || null,
      status: "active",
      bestFor: m.bestFor || null,
      description: m.description || null,
      prices:
        m.inputPerMtok !== null || m.outputPerMtok !== null
          ? [
              {
                inputPerMtok: m.inputPerMtok,
                outputPerMtok: m.outputPerMtok,
                cachedInputPerMtok: m.cachedInputPerMtok,
                batchDiscountPct: null,
                notes: null,
                conflictNote: null,
                isPreferred: true,
                effectiveFrom: m.priceCheckedAt ?? m.releasedAt,
                effectiveTo: null,
                source: {
                  url: m.priceSourceUrl,
                  publisher: m.companyName,
                  title: `${m.name} pricing`,
                  fetchedAt: m.priceCheckedAt ?? m.releasedAt,
                },
              },
            ]
          : [],
      scores: m.scores.map((s) => ({
        benchmarkSlug: s.benchmarkSlug,
        valueText: s.valueText || null,
        valueNum: s.valueNum,
        unit: s.unit,
        harness: null,
        conflictNote: null,
        isPreferred: true,
        measuredAt: s.measuredAt,
        source: {
          url: s.sourceUrl,
          publisher: s.publisher,
          title: `${m.name} — ${s.benchmarkName}`,
          fetchedAt: s.measuredAt,
        },
      })),
      useCases: [],
    })),
  });
}

const COMPANY_WEBSITES: Record<string, string> = {
  anthropic: "https://www.anthropic.com",
  openai: "https://openai.com",
  google: "https://ai.google.dev",
  xai: "https://x.ai",
  meta: "https://llama.meta.com",
  deepseek: "https://www.deepseek.com",
  mistral: "https://mistral.ai",
  qwen: "https://qwenlm.github.io",
  "alibaba-qwen": "https://qwenlm.github.io",
  cohere: "https://cohere.com",
  perplexity: "https://www.perplexity.ai",
  moonshot: "https://platform.moonshot.ai",
  "z-ai": "https://z.ai",
  minimax: "https://www.minimaxi.com",
  microsoft: "https://azure.microsoft.com",
  amazon: "https://aws.amazon.com/bedrock/",
};

function slugifyModelName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseContextLabel(label: string | null | undefined): number | null {
  if (!label) return null;
  const match = label.trim().match(/^(\d+(?:\.\d+)?)\s*([km])$/i);
  if (!match) return null;
  const num = Number(match[1]);
  const unit = match[2]!.toUpperCase();
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * (unit === "M" ? 1_000_000 : 1_000));
}

export function normalizeSeedDataset(raw: unknown): SeedDataset {
  const direct = seedDatasetSchema.safeParse(raw);
  if (direct.success) return direct.data;

  const obj = raw as {
    asOf?: string;
    companies?: Array<{
      slug: string;
      name: string;
      sortOrder?: number;
      blurb?: string | null;
      guide?: string[];
      models?: Array<{
        name: string;
        apiId?: string | null;
        contextLabel?: string | null;
        priceInPerMTok?: number | null;
        priceOutPerMTok?: number | null;
        bestFor?: string | null;
        benchmarks?: string[];
        openWeights?: boolean;
        license?: string | null;
      }>;
    }>;
  };

  if (!obj || !Array.isArray(obj.companies)) {
    throw new Error("Unrecognized seed-models.json format.");
  }

  const asOf = obj.asOf ?? new Date().toISOString().slice(0, 10);
  const staticDataset = buildDatasetFromStaticCatalog();
  const benchmarkMap = new Map(staticDataset.benchmarks.map((b) => [b.slug, b]));
  benchmarkMap.set("aa-intelligence-index", {
    slug: "aa-intelligence-index",
    name: "Artificial Analysis Intelligence Index",
    publisher: "Artificial Analysis",
    kind: "independent",
    url: "https://artificialanalysis.ai/",
    description: "Composite intelligence index published by Artificial Analysis.",
  });
  benchmarkMap.set("seed-reported-notes", {
    slug: "seed-reported-notes",
    name: "Reported Benchmarks",
    publisher: "checkModels Seed",
    kind: "lab",
    url: null,
    description: "Benchmark summary recorded in seed-models.json with named primary sources.",
  });

  const canonicalSlug = (s: string) => (s === "alibaba-qwen" ? "qwen" : s);

  const companiesList = obj.companies.map((c, idx) => {
    const slug = canonicalSlug(c.slug);
    return {
      slug,
      name: slug === "qwen" ? "Qwen" : c.name,
      website: COMPANY_WEBSITES[slug] ?? "https://checkmodels.dev",
      blurb: c.blurb ?? null,
      sortOrder: c.sortOrder ?? idx,
    };
  });

  const seedModels: SeedDataset["models"] = [];
  for (const company of obj.companies) {
    const cSlug = canonicalSlug(company.slug);
    const companyWebsite = COMPANY_WEBSITES[cSlug] ?? "https://checkmodels.dev";
    for (const m of company.models ?? []) {
      const slug = slugifyModelName(m.apiId ?? m.name);
      const hasPrice = m.priceInPerMTok !== null && m.priceInPerMTok !== undefined;
      const hasOut = m.priceOutPerMTok !== null && m.priceOutPerMTok !== undefined;
      const scoresList: SeedDataset["models"][number]["scores"] = [];

      for (const note of m.benchmarks ?? []) {
        const aaMatch = note.match(/Artificial Analysis Index:?\s*(\d+(?:\.\d+)?)/i);
        if (aaMatch && benchmarkMap.has("aa-intelligence-index")) {
          scoresList.push({
            benchmarkSlug: "aa-intelligence-index",
            valueText: aaMatch[1]!,
            valueNum: Number(aaMatch[1]),
            unit: "pts",
            harness: null,
            conflictNote: null,
            isPreferred: true,
            measuredAt: new Date(asOf),
            source: {
              url: "https://artificialanalysis.ai/",
              publisher: "Artificial Analysis",
              title: `${m.name} — Artificial Analysis Index`,
              fetchedAt: new Date(asOf),
            },
          });
        }
      }

      const publicBenchmarkNotes = (m.benchmarks ?? [])
        .map((note) =>
          note
            .split(/\s*·\s*/)
            .map((part) => part.trim())
            .filter(
              (part) =>
                part.length > 0 &&
                !/artificial\s+analysis|\baa\s+(intelligence|coding|agentic)\s+index\b/i.test(part),
            )
            .join(" · "),
        )
        .filter((note) => note.length > 0);

      if (publicBenchmarkNotes.length > 0) {
        scoresList.push({
          benchmarkSlug: "seed-reported-notes",
          valueText: publicBenchmarkNotes.join(" · "),
          valueNum: null,
          unit: null,
          harness: null,
          conflictNote: null,
          isPreferred: true,
          measuredAt: new Date(asOf),
          source: {
            url: companyWebsite,
            publisher: company.name,
            title: `${m.name} benchmarks`,
            fetchedAt: new Date(asOf),
          },
        });
      }

      seedModels.push({
        companySlug: cSlug,
        slug,
        name: m.name,
        family: m.name.split(" ")[0] ?? null,
        apiId: m.apiId ?? null,
        tier: "Seed",
        modalitiesIn: ["text"],
        modalitiesOut: ["text"],
        contextTokens: parseContextLabel(m.contextLabel),
        maxOutputTokens: null,
        openWeights: Boolean(m.openWeights),
        license: m.license ?? null,
        releasedAt: new Date(asOf),
        status: "active",
        bestFor: m.bestFor ?? null,
        description: m.bestFor ?? null,
        prices:
          hasPrice || hasOut
            ? [
                {
                  inputPerMtok: m.priceInPerMTok ?? null,
                  outputPerMtok: m.priceOutPerMTok ?? null,
                  cachedInputPerMtok: null,
                  batchDiscountPct: null,
                  notes: null,
                  conflictNote: null,
                  isPreferred: true,
                  effectiveFrom: new Date(asOf),
                  effectiveTo: null,
                  source: {
                    url: companyWebsite,
                    publisher: company.name,
                    title: `${m.name} pricing`,
                    fetchedAt: new Date(asOf),
                  },
                },
              ]
            : [],
        scores: scoresList,
        useCases: [],
      });
    }
  }

  return seedDatasetSchema.parse({
    companies: companiesList,
    benchmarks: Array.from(benchmarkMap.values()),
    useCases: [],
    models: seedModels,
  });
}

async function main() {
  const rootSeedPath = resolve(process.cwd(), "seed-models.json");
  const subSeedPath = resolve(process.cwd(), "seed", "seed-models.json");
  let rawJson: unknown = null;

  for (const candidate of [rootSeedPath, subSeedPath]) {
    try {
      const rawText = await readFile(candidate, "utf8");
      rawJson = JSON.parse(rawText);
      console.log(`Loaded seed dataset from ${candidate}`);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        continue;
      }
      throw err;
    }
  }

  const staticDataset = buildDatasetFromStaticCatalog();
  const { db, client } = createWriteDbClient();
  try {
    await db.transaction(async (tx) => {
      const txDb = tx as unknown as DbClient;
      // Merge static 16 models first, then the 34 seed models without clobbering curated/live data
      await seedDatabase(txDb, staticDataset);
      if (rawJson) {
        const normalized = normalizeSeedDataset(rawJson);
        await seedDatabase(txDb, normalized);
        console.log(
          `Seeded ${normalized.companies.length} companies and ${normalized.models.length} seed models (merged with static catalog).`,
        );
      } else {
        console.log("No seed-models.json found; seeded static catalog only.");
      }
    });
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
