-- Wave 2: Operations & History (additive, idempotent DDL)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'sync_run_status') THEN
    CREATE TYPE "public"."sync_run_status" AS ENUM('running', 'succeeded', 'partial', 'failed');
  END IF;
END $$;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "sync_runs" (
  "id" serial PRIMARY KEY NOT NULL,
  "source" text NOT NULL,
  "trigger" text NOT NULL,
  "status" "sync_run_status" DEFAULT 'running' NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  "duration_ms" integer,
  "auto_published_models" integer DEFAULT 0 NOT NULL,
  "auto_updated_prices" integer DEFAULT 0 NOT NULL,
  "auto_filled_specs" integer DEFAULT 0 NOT NULL,
  "staged_models" integer DEFAULT 0 NOT NULL,
  "staged_prices" integer DEFAULT 0 NOT NULL,
  "staged_scores" integer DEFAULT 0 NOT NULL,
  "dropped_rows" integer DEFAULT 0 NOT NULL,
  "unmatched_count" integer DEFAULT 0 NOT NULL,
  "snapshot_ref" text,
  "warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "error_message" text
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "sync_runs_source_started_at_idx" ON "sync_runs" ("source", "started_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sync_runs_started_at_idx" ON "sync_runs" ("started_at");--> statement-breakpoint

ALTER TABLE "prices" ADD COLUMN IF NOT EXISTS "last_checked_at" timestamp with time zone;--> statement-breakpoint
UPDATE "prices" SET "last_checked_at" = "effective_from" WHERE "last_checked_at" IS NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "publish_snapshots_created_at_idx" ON "publish_snapshots" ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prices_model_effective_from_idx" ON "prices" ("model_id", "effective_from");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scores_model_measured_idx" ON "scores" ("model_id", "measured_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "changelog_model_happened_idx" ON "changelog" ("model_id", "happened_at");
