-- Phase 1 integrity & hot-query indexes (safe idempotent migration)
-- Note: Partial unique indexes require existing duplicate active prices / preferred scores to be absent.
-- Before applying to an existing DB with duplicates, inspect:
--   SELECT model_id, COUNT(*) FROM prices WHERE effective_to IS NULL GROUP BY 1 HAVING COUNT(*) > 1;
--   SELECT model_id, benchmark_id, COUNT(*) FROM scores WHERE is_preferred = true GROUP BY 1, 2 HAVING COUNT(*) > 1;
--   SELECT url, publisher, COUNT(*) FROM sources GROUP BY 1, 2 HAVING COUNT(*) > 1;

CREATE INDEX IF NOT EXISTS "models_released_at_idx" ON "models" ("released_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "models_api_id_idx" ON "models" ("api_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sources_url_publisher_unique_idx" ON "sources" ("url", "publisher");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prices_effective_from_idx" ON "prices" ("effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "prices_active_model_unique_idx" ON "prices" ("model_id") WHERE "effective_to" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scores_benchmark_id_idx" ON "scores" ("benchmark_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scores_preferred_measured_idx" ON "scores" ("is_preferred", "measured_at", "id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "scores_preferred_model_benchmark_unique_idx" ON "scores" ("model_id", "benchmark_id") WHERE "is_preferred" = true;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "changelog_happened_at_idx" ON "changelog" ("happened_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "changelog_model_kind_idx" ON "changelog" ("model_id", "kind");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staging_changes_state_id_idx" ON "staging_changes" ("state", "id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staging_changes_state_entity_idx" ON "staging_changes" ("state", "entity");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staging_changes_created_at_idx" ON "staging_changes" ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "publish_snapshots_model_id_idx" ON "publish_snapshots" ("model_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "publish_snapshots_staging_id_idx" ON "publish_snapshots" ("staging_change_id");--> statement-breakpoint

-- Non-negative pricing checks (NOT VALID avoids scanning historic rows until validated)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'prices_non_negative_check') THEN
    ALTER TABLE "prices"
      ADD CONSTRAINT "prices_non_negative_check"
      CHECK (
        ("input_per_mtok" IS NULL OR "input_per_mtok" >= 0) AND
        ("output_per_mtok" IS NULL OR "output_per_mtok" >= 0) AND
        ("cached_input_per_mtok" IS NULL OR "cached_input_per_mtok" >= 0)
      ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'prices_batch_discount_range_check') THEN
    ALTER TABLE "prices"
      ADD CONSTRAINT "prices_batch_discount_range_check"
      CHECK ("batch_discount_pct" IS NULL OR ("batch_discount_pct" >= 0 AND "batch_discount_pct" <= 100))
      NOT VALID;
  END IF;
END $$;
