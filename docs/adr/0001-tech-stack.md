# ADR 0001: Fixed Tech Stack & Architecture

- **Status**: Accepted
- **Date**: 2026-12-11

## Context

`checkModels` serves spiky, read-heavy developer traffic while maintaining strict data provenance (every price and benchmark linked to a source and timestamp) and a human-reviewed ingestion pipeline.

## Decision

- **Language**: TypeScript (`strict: true`, `noImplicitAny: true`, `noUncheckedIndexedAccess: true`, `@typescript-eslint/no-explicit-any: error`).
- **Framework**: Next.js App Router with static generation and on-demand tag-based revalidation (`company:{slug}`, `model:{slug}`).
- **Styling**: Tailwind CSS + CSS variables for light/dark themes, `Inter` and `Inter Tight` via `next/font/google`.
- **Database & Validation (Phase 1+)**: PostgreSQL (Neon-compatible) + Drizzle ORM + Zod.
- **Search (Phase 2+)**: Client-side MiniSearch behind a `SearchProvider` interface so it can migrate to Postgres `pg_trgm` or Meilisearch without touching UI components.
- **Testing & CI**: Vitest, Playwright, ESLint, Prettier, GitHub Actions.

## Consequences

- Core logic remains portable and free of vendor-only APIs.
- Public pages remain available from CDN/stale cache even during database outages.
