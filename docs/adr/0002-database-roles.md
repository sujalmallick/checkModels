# ADR 0002: Least-Privilege PostgreSQL Roles

- **Status**: Proposed (requires owner approval before creating roles in Neon/Postgres)
- **Date**: 2026-12-11

## Context

Public pages and public API routes only ever read published model data, whereas ingestion jobs write only to `sources` and `staging_changes`, and `/admin` publishes approved changes and snapshots.

## Proposal

Define three distinct PostgreSQL roles instead of using the database owner role everywhere:

1. **`checkmodels_reader`** (Public web / cache-miss reads):
   - `SELECT` on `companies`, `models`, `prices`, `benchmarks`, `scores`, `sources`, `use_cases`, `model_use_cases`, `changelog`.
   - No `INSERT`, `UPDATE`, `DELETE`, or access to `staging_changes` / `audit_log`.
2. **`checkmodels_ingestor`** (Scheduled ingestion job):
   - `SELECT` on published tables for diffing.
   - `INSERT` on `sources` and `staging_changes` only.
   - Cannot modify `prices`, `models`, `changelog`, or `publish_snapshots`.
3. **`checkmodels_admin`** (Authenticated `/admin` publish & rollback):
   - `SELECT`, `INSERT`, `UPDATE` on `prices`, `sources`, `changelog`, `staging_changes`, `publish_snapshots`, `audit_log`.
   - No `DROP`, `TRUNCATE`, or schema DDL (migrations run separately with owner credentials in CI/deploy).

## Next Step

Wait for owner approval before provisioning these roles and connection strings in Neon.
