# Architecture Overview

## Core Principle

**checkModels** is a read-heavy, slow-changing directory (~20,000:1 read-to-write ratio). The **read path never waits on the write path**.

```
READ PATH (99.9% of traffic)
Browser --> CDN edge cache --> Next.js (pre-built pages, tag-based revalidation)
                                   |
                                   v (only on cache miss or tag refresh)
                              PostgreSQL (Neon)

WRITE PATH (a few times a day)
Scheduled job (GitHub Actions cron)
  --> fetch sources --> extract --> validate (Zod) --> diff vs current
  --> staging_changes --> human review in /admin --> publish
  --> revalidate cache tags (company:{slug}, model:{slug}) --> CDN serves fresh pages
```

## Non-Negotiable Data Rules

1. Every fact (price, benchmark score) has a source URL and date.
2. Prices are append-only (`effective_from` / `effective_to`), never overwritten.
3. Unknown values remain `null` (rendered as `—`), never guessed.
4. Independent benchmark scores and lab-reported scores are stored and labelled separately.
5. Nothing auto-publishes; ingestion writes only to `staging_changes` for human approval.
