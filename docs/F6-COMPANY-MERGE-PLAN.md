# F6 Plan: Merge Duplicate Company Slugs (`alibaba-qwen` → `qwen`)

**Status**: Plan only — awaiting owner approval before execution.

## Current State in Neon `dev`

- `qwen` (`Qwen`) holds the catalog models (`qwen3-235b`, `qwen-2-5-coder-32b`) and is the slug used in `lib/data/models.ts`, `lib/brand.ts`, and `lib/sync/live-sync.ts` (`TRACKED_COMPANIES["qwen"]`).
- `alibaba-qwen` (`Alibaba Qwen`) was created by `seed-models.json` and holds `qwen4-max`.

## Canonical Slug

- **Canonical slug**: `qwen` (matches `CompanySlug`, `lib/brand.ts`, `CompanyLogo`, and OpenRouter ingestion).
- **Deprecated slug**: `alibaba-qwen` (will `308 Permanent Redirect` to `/c/qwen`).

## Step-by-Step Reversible Plan

1. **Database merge script (`scripts/merge-company.ts`, transactional & reversible)**:
   - Inside `db.transaction`:
     - Snapshot `alibaba-qwen` company row and affected `models.id`s into `audit_log` (`action: "merge_company"`, `details: { from: "alibaba-qwen", to: "qwen", modelIds: [...] }`) so the exact prior `company_id` is preserved for rollback.
     - `UPDATE models SET company_id = <qwen_id> WHERE company_id = <alibaba_qwen_id>;`
     - `DELETE FROM companies WHERE id = <alibaba_qwen_id>;` (only after verifying `0` models still reference `alibaba_qwen_id`).
   - Reversibility: a `--rollback <audit_log_id>` flag recreates `alibaba-qwen` and restores `company_id` for the recorded `modelIds`.
2. **Seed & ingestion alignment**:
   - Map `"alibaba-qwen"` → `"qwen"` in `scripts/seed.ts` (and/or update `seed-models.json` slug to `"qwen"`) so re-seeding never recreates `alibaba-qwen`.
3. **HTTP `308` redirect**:
   - Add a `308` permanent redirect in `next.config.ts` (`redirects()`): `/c/alibaba-qwen` → `/c/qwen`.
4. **Sitemap & canonicals**:
   - `app/sitemap.ts` reads `getCompanies()`, so `/c/alibaba-qwen` automatically disappears from `sitemap.xml` once removed from `companies`.
   - `/c/qwen` keeps `alternates.canonical: "/c/qwen"`.
