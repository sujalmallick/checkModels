import { z } from "zod";

const nonEmptyString = z.string().trim().min(1);
const nullableString = z.string().trim().min(1).nullable();
const isoDateSchema = z.coerce.date();

export const sourceSchema = z.object({
  url: z.string().url(),
  publisher: nonEmptyString,
  title: nonEmptyString,
  fetchedAt: isoDateSchema,
});

export const companySeedSchema = z.object({
  slug: nonEmptyString,
  name: nonEmptyString,
  website: z.string().url().nullable().default(null),
  blurb: nullableString.default(null),
  sortOrder: z.number().int().nonnegative().default(0),
});

export const benchmarkSeedSchema = z.object({
  slug: nonEmptyString,
  name: nonEmptyString,
  publisher: nonEmptyString,
  kind: z.enum(["independent", "lab"]),
  url: z.string().url().nullable().default(null),
  description: nullableString.default(null),
});

export const useCaseSeedSchema = z.object({
  slug: nonEmptyString,
  title: nonEmptyString,
  summary: nullableString.default(null),
});

export const priceSeedSchema = z.object({
  inputPerMtok: z.number().nonnegative().nullable(),
  outputPerMtok: z.number().nonnegative().nullable(),
  cachedInputPerMtok: z.number().nonnegative().nullable().default(null),
  batchDiscountPct: z.number().min(0).max(100).nullable().default(null),
  notes: nullableString.default(null),
  conflictNote: nullableString.default(null),
  isPreferred: z.boolean().default(true),
  effectiveFrom: isoDateSchema,
  effectiveTo: isoDateSchema.nullable().default(null),
  source: sourceSchema,
});

export const scoreSeedSchema = z
  .object({
    benchmarkSlug: nonEmptyString,
    valueText: nullableString.default(null),
    valueNum: z.number().nullable().default(null),
    unit: nullableString.default(null),
    harness: nullableString.default(null),
    conflictNote: nullableString.default(null),
    isPreferred: z.boolean().default(true),
    measuredAt: isoDateSchema,
    source: sourceSchema,
  })
  .refine((data) => data.valueText !== null || data.valueNum !== null, {
    message: "Score must include either valueText or valueNum.",
  });

export const modelSeedSchema = z.object({
  companySlug: nonEmptyString,
  slug: nonEmptyString,
  name: nonEmptyString,
  family: nullableString.default(null),
  apiId: nullableString.default(null),
  tier: nullableString.default(null),
  modalitiesIn: z.array(nonEmptyString).default([]),
  modalitiesOut: z.array(nonEmptyString).default([]),
  contextTokens: z.number().int().positive().nullable().default(null),
  maxOutputTokens: z.number().int().positive().nullable().default(null),
  openWeights: z.boolean().default(false),
  license: nullableString.default(null),
  releasedAt: isoDateSchema.nullable().default(null),
  status: nullableString.default(null),
  bestFor: nullableString.default(null),
  description: nullableString.default(null),
  prices: z.array(priceSeedSchema).default([]),
  scores: z.array(scoreSeedSchema).default([]),
  useCases: z
    .array(
      z.object({
        useCaseSlug: nonEmptyString,
        rationale: nullableString.default(null),
        sortOrder: z.number().int().nonnegative().default(0),
      }),
    )
    .default([]),
});

export const seedDatasetSchema = z.object({
  companies: z.array(companySeedSchema),
  benchmarks: z.array(benchmarkSeedSchema).default([]),
  useCases: z.array(useCaseSeedSchema).default([]),
  models: z.array(modelSeedSchema),
});

export type SeedDataset = z.infer<typeof seedDatasetSchema>;
export type CompanySeed = z.infer<typeof companySeedSchema>;
export type ModelSeed = z.infer<typeof modelSeedSchema>;
export type PriceSeed = z.infer<typeof priceSeedSchema>;
export type ScoreSeed = z.infer<typeof scoreSeedSchema>;
export type SourceSeed = z.infer<typeof sourceSchema>;
