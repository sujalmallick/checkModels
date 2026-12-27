# Architecture Overview

## Core Principle

**checkModels** is a read-heavy, slow-changing directory (~20,000:1 read-to-write ratio). The **read path never waits on the write path**.

```
READ PATH (99.9% of traffic)
Browser --> CDN edge cache --> Next.js (pre-built pages, tag-based revalidation)
                                   |
                                   v (only on cache miss or tag refresh)
                              PostgreSQL (Neon)

WRITE PATH (scheduled or webhook-triggered)
Sync jobs (/api/cron/sync, /api/webhooks/sync, scripts/sync-live.ts, scripts/sync-livebench.ts)
  --> fetch sources --> validate (Zod + SSRF allowlist) --> diff vs current
  --> safe updates auto-publish with publish_snapshots & audit_log
  --> risky jumps / $0 flips / unverified scores --> staging_changes --> human review in /admin
  --> revalidate cache tags (models:public, company:{slug}, model:{slug}) --> CDN serves fresh pages
```

## Non-Negotiable Data Rules

1. Every fact (price, benchmark score) has a source URL and date.
2. Prices are append-only (`effective_from` / `effective_to`), never overwritten.
3. Unknown values remain `null` (rendered as `—`), never guessed.
4. Independent benchmark scores and lab-reported scores are stored and labelled separately.
5. Hybrid publishing uses strict guardrails: safe price changes auto-publish with append-only `publish_snapshots` for one-click rollback, while large price jumps (`>3x`), `$0` flips, price wipes, and risky changes are gated in `staging_changes` for human approval.
