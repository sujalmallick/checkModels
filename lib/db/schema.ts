import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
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
export const syncRunStatusEnum = pgEnum("sync_run_status", [
  "running",
  "succeeded",
  "partial",
  "failed",
]);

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
    index("models_released_at_idx").on(table.releasedAt),
    index("models_api_id_idx").on(table.apiId),
  ],
);

export const sources = pgTable(
  "sources",
  {
    id: serial("id").primaryKey(),
    url: text("url").notNull(),
    publisher: text("publisher").notNull(),
    title: text("title").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [uniqueIndex("sources_url_publisher_unique_idx").on(table.url, table.publisher)],
);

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
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "restrict" }),
  },
  (table) => [
    index("prices_model_id_effective_to_idx").on(table.modelId, table.effectiveTo),
    index("prices_effective_from_idx").on(table.effectiveFrom),
    index("prices_model_effective_from_idx").on(table.modelId, table.effectiveFrom),
    uniqueIndex("prices_active_model_unique_idx")
      .on(table.modelId)
      .where(sql`${table.effectiveTo} IS NULL`),
  ],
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
  (table) => [
    index("scores_model_id_idx").on(table.modelId),
    index("scores_benchmark_id_idx").on(table.benchmarkId),
    index("scores_preferred_measured_idx").on(table.isPreferred, table.measuredAt, table.id),
    index("scores_model_measured_idx").on(table.modelId, table.measuredAt),
    uniqueIndex("scores_preferred_model_benchmark_unique_idx")
      .on(table.modelId, table.benchmarkId)
      .where(sql`${table.isPreferred} = true`),
  ],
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

export const changelog = pgTable(
  "changelog",
  {
    id: serial("id").primaryKey(),
    modelId: integer("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "cascade" }),
    kind: changelogKindEnum("kind").notNull(),
    summary: text("summary").notNull(),
    happenedAt: timestamp("happened_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("changelog_happened_at_idx").on(table.happenedAt),
    index("changelog_model_kind_idx").on(table.modelId, table.kind),
    index("changelog_model_happened_idx").on(table.modelId, table.happenedAt),
  ],
);

export const stagingChanges = pgTable(
  "staging_changes",
  {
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
  },
  (table) => [
    index("staging_changes_state_id_idx").on(table.state, table.id),
    index("staging_changes_state_entity_idx").on(table.state, table.entity),
    index("staging_changes_created_at_idx").on(table.createdAt),
  ],
);

export const publishSnapshots = pgTable(
  "publish_snapshots",
  {
    id: serial("id").primaryKey(),
    stagingChangeId: integer("staging_change_id").references(() => stagingChanges.id, {
      onDelete: "set null",
    }),
    modelId: integer("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "cascade" }),
    previousPriceId: integer("previous_price_id"),
    previousEffectiveTo: timestamp("previous_effective_to", { withTimezone: true }),
    newPriceId: integer("new_price_id"),
    changelogId: integer("changelog_id"),
    snapshotData: jsonb("snapshot_data").$type<Record<string, unknown>>().notNull(),
    createdBy: text("created_by").notNull(),
    rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
    rolledBackBy: text("rolled_back_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("publish_snapshots_model_id_idx").on(table.modelId),
    index("publish_snapshots_staging_id_idx").on(table.stagingChangeId),
    index("publish_snapshots_created_at_idx").on(table.createdAt),
  ],
);

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: serial("id").primaryKey(),
    source: text("source").notNull(),
    trigger: text("trigger").notNull(),
    status: syncRunStatusEnum("status").notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
    autoPublishedModels: integer("auto_published_models").notNull().default(0),
    autoUpdatedPrices: integer("auto_updated_prices").notNull().default(0),
    autoFilledSpecs: integer("auto_filled_specs").notNull().default(0),
    stagedModels: integer("staged_models").notNull().default(0),
    stagedPrices: integer("staged_prices").notNull().default(0),
    stagedScores: integer("staged_scores").notNull().default(0),
    droppedRows: integer("dropped_rows").notNull().default(0),
    unmatchedCount: integer("unmatched_count").notNull().default(0),
    snapshotRef: text("snapshot_ref"),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    errorMessage: text("error_message"),
  },
  (table) => [
    index("sync_runs_source_started_at_idx").on(table.source, table.startedAt),
    index("sync_runs_started_at_idx").on(table.startedAt),
  ],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    actorGithubId: text("actor_github_id").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("audit_log_created_at_idx").on(table.createdAt)],
);

export const modelExternalIds = pgTable(
  "model_external_ids",
  {
    id: serial("id").primaryKey(),
    modelId: integer("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    externalSlug: text("external_slug").notNull(),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("model_external_ids_source_slug_idx").on(table.source, table.externalSlug),
    uniqueIndex("model_external_ids_model_source_idx").on(table.modelId, table.source),
  ],
);

export const modelMetrics = pgTable(
  "model_metrics",
  {
    id: serial("id").primaryKey(),
    modelId: integer("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "cascade" }),
    metric: text("metric").notNull(),
    value: doublePrecision("value"),
    unit: text("unit").notNull(),
    version: text("version").notNull(),
    variant: text("variant"),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "restrict" }),
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("model_metrics_model_metric_idx").on(table.modelId, table.metric)],
);
