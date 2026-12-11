CREATE TYPE "public"."benchmark_kind" AS ENUM('independent', 'lab');--> statement-breakpoint
CREATE TYPE "public"."changelog_kind" AS ENUM('price', 'release', 'deprecation');--> statement-breakpoint
CREATE TYPE "public"."staging_state" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TABLE "benchmarks" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"publisher" text NOT NULL,
	"kind" "benchmark_kind" NOT NULL,
	"url" text,
	"description" text,
	CONSTRAINT "benchmarks_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "changelog" (
	"id" serial PRIMARY KEY NOT NULL,
	"model_id" integer NOT NULL,
	"kind" "changelog_kind" NOT NULL,
	"summary" text NOT NULL,
	"happened_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"website" text,
	"blurb" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "companies_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "model_use_cases" (
	"model_id" integer NOT NULL,
	"use_case_id" integer NOT NULL,
	"rationale" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "model_use_cases_model_id_use_case_id_pk" PRIMARY KEY("model_id","use_case_id")
);
--> statement-breakpoint
CREATE TABLE "models" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" integer NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"family" text,
	"api_id" text,
	"tier" text,
	"modalities_in" text[] DEFAULT '{}' NOT NULL,
	"modalities_out" text[] DEFAULT '{}' NOT NULL,
	"context_tokens" integer,
	"max_output_tokens" integer,
	"open_weights" boolean DEFAULT false NOT NULL,
	"license" text,
	"released_at" timestamp with time zone,
	"status" text,
	"best_for" text,
	"description" text
);
--> statement-breakpoint
CREATE TABLE "prices" (
	"id" serial PRIMARY KEY NOT NULL,
	"model_id" integer NOT NULL,
	"input_per_mtok" numeric(12, 6),
	"output_per_mtok" numeric(12, 6),
	"cached_input_per_mtok" numeric(12, 6),
	"batch_discount_pct" numeric(5, 2),
	"notes" text,
	"conflict_note" text,
	"is_preferred" boolean DEFAULT true NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"effective_to" timestamp with time zone,
	"source_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scores" (
	"id" serial PRIMARY KEY NOT NULL,
	"model_id" integer NOT NULL,
	"benchmark_id" integer NOT NULL,
	"value_text" text,
	"value_num" numeric(12, 4),
	"unit" text,
	"harness" text,
	"conflict_note" text,
	"is_preferred" boolean DEFAULT true NOT NULL,
	"measured_at" timestamp with time zone NOT NULL,
	"source_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"publisher" text NOT NULL,
	"title" text NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staging_changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity" text NOT NULL,
	"entity_id" integer,
	"payload" jsonb NOT NULL,
	"source_id" integer NOT NULL,
	"confidence" numeric(4, 3),
	"state" "staging_state" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "use_cases" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	CONSTRAINT "use_cases_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "changelog" ADD CONSTRAINT "changelog_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_use_cases" ADD CONSTRAINT "model_use_cases_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_use_cases" ADD CONSTRAINT "model_use_cases_use_case_id_use_cases_id_fk" FOREIGN KEY ("use_case_id") REFERENCES "public"."use_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scores" ADD CONSTRAINT "scores_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scores" ADD CONSTRAINT "scores_benchmark_id_benchmarks_id_fk" FOREIGN KEY ("benchmark_id") REFERENCES "public"."benchmarks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scores" ADD CONSTRAINT "scores_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staging_changes" ADD CONSTRAINT "staging_changes_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "models_company_id_idx" ON "models" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "models_slug_idx" ON "models" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "prices_model_id_effective_to_idx" ON "prices" USING btree ("model_id","effective_to");--> statement-breakpoint
CREATE INDEX "scores_model_id_idx" ON "scores" USING btree ("model_id");