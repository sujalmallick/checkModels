import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const benchmarkKindEnum = pgEnum("benchmark_kind", ["independent", "lab"]);
export const changelogKindEnum = pgEnum("changelog_kind", ["price", "release", "deprecation"]);
export const stagingStateEnum = pgEnum("staging_state", ["pending", "approved", "rejected"]);

export const companies = pgTable("companies", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  website: text("website"),
  blurb: text("blurb"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const models = pgTable(
  "models",
  {
    id: serial("id").primaryKey(),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    family: text("family"),
    apiId: text("api_id"),
    tier: text("tier"),
    modalitiesIn: text("modalities_in").array().notNull().default([]),
    modalitiesOut: text("modalities_out").array().notNull().default([]),
    contextTokens: integer("context_tokens"),
    maxOutputTokens: integer("max_output_tokens"),
    openWeights: boolean("open_weights").notNull().default(false),
    license: text("license"),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    status: text("status"),
    bestFor: text("best_for"),
    description: text("description"),
  },
  (table) => [
    index("models_company_id_idx").on(table.companyId),
    uniqueIndex("models_slug_idx").on(table.slug),
  ],
);

export const sources = pgTable("sources", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  publisher: text("publisher").notNull(),
  title: text("title").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
});

export const prices = pgTable(
  "prices",
  {
    id: serial("id").primaryKey(),
    modelId: integer("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "cascade" }),
    inputPerMtok: numeric("input_per_mtok", { precision: 12, scale: 6 }),
    outputPerMtok: numeric("output_per_mtok", { precision: 12, scale: 6 }),
    cachedInputPerMtok: numeric("cached_input_per_mtok", { precision: 12, scale: 6 }),
    batchDiscountPct: numeric("batch_discount_pct", { precision: 5, scale: 2 }),
    notes: text("notes"),
    conflictNote: text("conflict_note"),
    isPreferred: boolean("is_preferred").notNull().default(true),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "restrict" }),
  },
  (table) => [index("prices_model_id_effective_to_idx").on(table.modelId, table.effectiveTo)],
);

export const benchmarks = pgTable("benchmarks", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  publisher: text("publisher").notNull(),
  kind: benchmarkKindEnum("kind").notNull(),
  url: text("url"),
  description: text("description"),
});

export const scores = pgTable(
  "scores",
  {
    id: serial("id").primaryKey(),
    modelId: integer("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "cascade" }),
    benchmarkId: integer("benchmark_id")
      .notNull()
      .references(() => benchmarks.id, { onDelete: "cascade" }),
    valueText: text("value_text"),
    valueNum: numeric("value_num", { precision: 12, scale: 4 }),
    unit: text("unit"),
    harness: text("harness"),
    conflictNote: text("conflict_note"),
    isPreferred: boolean("is_preferred").notNull().default(true),
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "restrict" }),
  },
  (table) => [index("scores_model_id_idx").on(table.modelId)],
);

export const useCases = pgTable("use_cases", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  summary: text("summary"),
});

export const modelUseCases = pgTable(
  "model_use_cases",
  {
    modelId: integer("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "cascade" }),
    useCaseId: integer("use_case_id")
      .notNull()
      .references(() => useCases.id, { onDelete: "cascade" }),
    rationale: text("rationale"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.modelId, table.useCaseId] })],
);

export const changelog = pgTable("changelog", {
  id: serial("id").primaryKey(),
  modelId: integer("model_id")
    .notNull()
    .references(() => models.id, { onDelete: "cascade" }),
  kind: changelogKindEnum("kind").notNull(),
  summary: text("summary").notNull(),
  happenedAt: timestamp("happened_at", { withTimezone: true }).notNull(),
});

export const stagingChanges = pgTable("staging_changes", {
  id: serial("id").primaryKey(),
  entity: text("entity").notNull(),
  entityId: integer("entity_id"),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  sourceId: integer("source_id")
    .notNull()
    .references(() => sources.id, { onDelete: "restrict" }),
  confidence: numeric("confidence", { precision: 4, scale: 3 }),
  state: stagingStateEnum("state").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
