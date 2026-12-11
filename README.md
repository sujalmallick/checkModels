# checkModels

A fast, minimal public directory of AI models—comparing pricing, context limits, capabilities, and verified benchmarks with source attribution.

## Tech Stack

- **Framework**: Next.js (App Router, TypeScript strict mode)
- **Styling**: Tailwind CSS + CSS theme tokens (`Inter` & `Inter Tight` via `next/font`)
- **Data Layer (Phase 1+)**: PostgreSQL (Neon-compatible) + Drizzle ORM + Zod
- **Quality**: ESLint, Prettier, Vitest, Playwright, GitHub Actions CI

## Getting Started

1. Copy environment variables:
   ```bash
   cp .env.example .env.local
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start local Next.js dev server
- `npm run build` — Production build
- `npm run typecheck` — Run strict TypeScript check
- `npm run lint` — Run ESLint
- `npm run format:check` — Verify Prettier formatting
- `npm test` — Run Vitest unit tests
- `npm run test:e2e` — Run Playwright E2E tests
