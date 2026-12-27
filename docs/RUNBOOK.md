# Operations & Recovery Runbook (`checkModels`)

## 1. Wrong Price or Bad Publish Is Live

1. Open `/admin` (authenticated via GitHub allowlist).
2. Locate the publish entry in the **Recent Publishes / Snapshots** section.
3. Click **Rollback** — this runs a single database transaction restoring the previous `prices` row (`effective_to = NULL`), marking the reverted row/snapshot, logging to `audit_log`, and calling `revalidateModelTags(companySlug, modelSlug)`.
4. Verify `/m/[model]` and `/api/v1/models` reflect the restored price.

## 2. Ingestion Job Fails

1. Check `/admin` → **Sync Runs** (backed by the `sync_runs` ledger) and CI/workflow logs (`.github/workflows/ci.yml`, `.github/workflows/security.yml`, Vercel logs for `/api/cron/sync` and `/api/webhooks/sync`).
2. Old published data remains live because sync jobs fail closed on Zod validation, drift guards, advisory lock contention, or SSRF/HTTP errors.
3. Fix the source adapter or schema, then re-run `scripts/sync-live.ts` / `scripts/sync-livebench.ts` or trigger `/admin` **Sync live APIs**.

## 3. Database Outage

1. Public pages (`/`, `/c/[company]`, `/m/[model]`, `/use/[usecase]`, `/benchmarks`) and `/api/v1/models` are served from CDN/Next.js `stale-while-revalidate` cache and do not hit Postgres on cache hits.
2. Check Neon status and `DATABASE_URL` connectivity.
3. Do not trigger manual tag revalidation during an outage so stale-while-revalidate pages stay warm.

## 4. Database Restore (Neon Point-in-Time Restore)

1. In the Neon Console, select the project → **Branches** → **Restore** (or create a branch from a timestamp _before_ the incident using Neon's Point-in-Time Restore / Time Travel).
2. Verify row counts and recent `prices` / `changelog` / `audit_log` rows on the restored branch.
3. Promote or swap `DATABASE_URL` to the restored branch, then trigger tag revalidation.
   _(Note: Live Neon PITR restore is documented here and should be rehearsed on a Neon staging branch once `DATABASE_URL` is provisioned.)_
