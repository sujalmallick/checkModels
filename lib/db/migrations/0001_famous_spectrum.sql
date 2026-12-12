CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_github_id" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_external_ids" (
	"id" serial PRIMARY KEY NOT NULL,
	"model_id" integer NOT NULL,
	"source" text NOT NULL,
	"external_slug" text NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "model_metrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"model_id" integer NOT NULL,
	"metric" text NOT NULL,
	"value" double precision,
	"unit" text NOT NULL,
	"version" text NOT NULL,
	"variant" text,
	"source_id" integer NOT NULL,
	"measured_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publish_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"staging_change_id" integer,
	"model_id" integer NOT NULL,
	"previous_price_id" integer,
	"previous_effective_to" timestamp with time zone,
	"new_price_id" integer,
	"changelog_id" integer,
	"snapshot_data" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"rolled_back_at" timestamp with time zone,
	"rolled_back_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "model_external_ids" ADD CONSTRAINT "model_external_ids_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_metrics" ADD CONSTRAINT "model_metrics_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_metrics" ADD CONSTRAINT "model_metrics_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publish_snapshots" ADD CONSTRAINT "publish_snapshots_staging_change_id_staging_changes_id_fk" FOREIGN KEY ("staging_change_id") REFERENCES "public"."staging_changes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publish_snapshots" ADD CONSTRAINT "publish_snapshots_model_id_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "model_external_ids_source_slug_idx" ON "model_external_ids" USING btree ("source","external_slug");--> statement-breakpoint
CREATE UNIQUE INDEX "model_external_ids_model_source_idx" ON "model_external_ids" USING btree ("model_id","source");--> statement-breakpoint
CREATE INDEX "model_metrics_model_metric_idx" ON "model_metrics" USING btree ("model_id","metric");