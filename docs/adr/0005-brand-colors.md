# ADR 0005: Company Brand Colors in `/lib/brand.ts`

## Status

Accepted

## Context

Previously, company card colors (`cardBg`, `cardSpine`, `cardInk`) lived only in the static fallback array `COMPANIES` in `lib/data/models.ts`. Any company added via `seed-models.json` or live sync (`alibaba-qwen`, `moonshot`, `z-ai`, `minimax`, `microsoft`) missed `FALLBACK_COMPANY_META` and fell back to a shared default (`#f4f1ea` / `#141414`), making 5 labs visually indistinguishable in the Orbit and Analytics views.

## Decision

Store all company brand palettes in a typed, single-source-of-truth map in `lib/brand.ts` (`BRAND_PALETTES`) rather than adding 3–4 visual columns to the Postgres `companies` table.

- **Why a typed module over DB columns:** Brand colors are pure presentation tokens owned by the UI, whereas the database stores factual model/pricing/benchmark data. Keeping presentation tokens in `lib/brand.ts` avoids schema churn while guaranteeing every company slug resolves deterministically.
- **Deterministic fallback:** For any future company slug not in `BRAND_PALETTES`, `generateBrandPalette(slug)` hashes the slug with FNV-1a and maps it via the golden angle (`137.508°`) to a distinct dark-theme-friendly HSL palette, automatically selecting `#f4f1ea` or `#141414` ink (and adjusting lightness if needed) to guarantee WCAG >= 4.5:1 text contrast.
- **Official vs inferred:** Each entry in `BRAND_PALETTES` marks `verified: true` for official lab brand colors and `verified: false` for inferred/guess palettes (`moonshot`, `z-ai`, `minimax`).

## Consequences

- Every company in `repository.ts`, `models.ts`, `OrbitView.tsx`, and `ExploreChartSvg.tsx` resolves to a unique, contrast-checked palette.
- Adding a new lab to Postgres automatically produces a stable, non-colliding card color without a DB migration.
