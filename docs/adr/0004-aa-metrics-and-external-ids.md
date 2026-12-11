# ADR 0004: Artificial Analysis Metrics & External IDs Schema

## Status

Proposed (Explore V2 Data Contract — before live ingestion)

## Context

Explore V2 introduces multi-lens scatter plots (Value, Speed, Memory, Benchmark Cost) powered by structured evaluation data shaped like the Artificial Analysis free endpoint (`/api/v2/language/models/free`). To support future ingestion without altering existing `models` or `scores` semantics, we need:

1. A stable mapping between internal `models.id` and external provider slugs (approved by an admin before publishing).
2. Versioned, unit-tagged metric storage so Intelligence Index versions (e.g. `v3.0`, `v4.0`) are never mixed on the same axis.
3. Explicit recording of which reasoning/effort variant was used when selecting the highest-effort score per model.
4. Strict `null` semantics: unmeasured metrics stay `null` and are never coerced to `0`.

## Decision

### 1. `model_external_ids`

Maps internal models to external source identifiers with explicit admin approval:

- `id` (serial PK)
- `model_id` (FK -> `models.id`, not null)
- `source` (text, not null — e.g. `'artificial_analysis'`, `'openrouter'`)
- `external_slug` (text, not null)
- `approved_by` (text, nullable — numeric GitHub ID of approving admin)
- `approved_at` (timestamp, nullable)
- Unique constraint on `(source, external_slug)` and `(model_id, source)`

### 2. `model_metrics`

Stores versioned, sourced point metrics:

- `id` (serial PK)
- `model_id` (FK -> `models.id`, not null)
- `metric` (text, not null — e.g. `'intelligence_index'`, `'performance_v3_tps'`, `'benchmark_cost_usd'`)
- `value` (doublePrecision, nullable — `null` means not measured, never `0`)
- `unit` (text, not null — e.g. `'index'`, `'tok/s'`, `'usd'`)
- `version` (text, not null — e.g. `'aa-intelligence-v3.0'`, `'performance_v3'`)
- `variant` (text, nullable — records the highest-effort variant selected, e.g. `'high'`, `'max'`, `'default'`)
- `source_id` (FK -> `sources.id`, not null)
- `measured_at` (timestamp, not null)

### 3. Invariants

- Never mix `intelligence_index` rows with different `version` values on the same chart Y-axis.
- Use `performance_v3` (`mean_output_tokens_per_second`) for speed; do not fall back to legacy v1/v2 speed fields.
- When multiple effort variants exist for a model, ingest the highest-effort variant and store its name in `variant`.
- Live `AA_API_KEY` calls remain disabled until Postgres is provisioned and admin staging/approval is live; Explore V2 reads from `lib/data/explore-fixture.ts`.

## Consequences

- Existing `OrbitView`, `ListView`, and `/api/v1/models` remain unaffected.
- Adding a new metric or index version does not require altering `models` columns.
