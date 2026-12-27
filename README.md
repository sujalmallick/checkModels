<div align="center">
  <img src="./app/icon.svg" alt="checkModels logo" width="64" height="64" />
  <h1>checkModels</h1>
  <p>A fast, minimal public directory of AI models — comparing pricing, context windows, capabilities, and sourced benchmarks.</p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
    <img src="https://img.shields.io/badge/Drizzle_ORM-Postgres-C5F74F?style=flat-square&logo=drizzle&logoColor=121211" alt="Drizzle ORM" />
    <img src="https://img.shields.io/badge/Neon-Serverless_Postgres-00E599?style=flat-square&logo=postgresql&logoColor=121211" alt="Neon Postgres" />
    <img src="https://img.shields.io/badge/Vitest-Unit_Tests-6E9F18?style=flat-square&logo=vitest&logoColor=white" alt="Vitest" />
    <img src="https://img.shields.io/badge/Playwright-E2E-2EAD33?style=flat-square&logo=playwright&logoColor=white" alt="Playwright" />
  </p>

  <p>
    <code>#ai-models</code> · <code>#llm-directory</code> · <code>#pricing-comparison</code> · <code>#benchmarks</code> · <code>#nextjs</code> · <code>#drizzle-orm</code>
  </p>
</div>

---

## Features

- **Orbit & Grid Discovery** — Interactive 3D orbit ring of active flagship models with keyboard and touch support.
- **Model List & Search** — Filter by company, open weights, pricing caps, context window, and input modalities.
- **Analytics Lenses** — Compare models by blended price vs. context window (`Memory`), plus `Value`, `Speed`, and `Benchmark cost` lenses when verified index scores are available.
- **Side-by-Side Compare** — Compare up to 3 models on `/compare` or via the `C` shortcut.
- **Data Provenance** — Public pages and APIs are read-only; live sync proposals stage into `staging_changes` for explicit review (`npm run review`).
- **SEO & Feeds** — Canonical URLs, JSON-LD (`WebSite` & `BreadcrumbList`), dynamic Open Graph images, `sitemap.xml`, `robots.txt`, and `rss.xml`.

## Tech Stack

| Layer               | Technology                                                            |
| ------------------- | --------------------------------------------------------------------- |
| **Framework**       | Next.js 16 (App Router, Turbopack, React 19)                          |
| **Language**        | TypeScript (strict mode)                                              |
| **Styling**         | Tailwind CSS, CSS theme tokens, `Inter` & `Inter Tight` (`next/font`) |
| **Database**        | PostgreSQL (Neon serverless) + Drizzle ORM + Zod                      |
| **Charts & Search** | `d3-scale`, `d3-delaunay`, `d3-zoom`, `d3-selection`, MiniSearch      |
| **Testing & CI**    | Vitest, Playwright, ESLint, Prettier, GitHub Actions, Gitleaks        |

## Getting Started

1. Copy environment variables:

   ```bash
   cp .env.example .env.local
   ```

   Set `DATABASE_URL` (pooled Neon URL) and `DATABASE_URL_UNPOOLED` (for migrations). For local review CLI writes, set `DATABASE_WRITE_URL`.

2. Install dependencies:

   ```bash
   npm install
   ```

3. Run migrations and seed data:

   ```bash
   npm run db:migrate
   npm run db:seed
   ```

4. Start the local development server:
   ```bash
   npm run dev
   ```

## Scripts

| Command                | Description                                                                  |
| ---------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`          | Start local Next.js dev server                                               |
| `npm run build`        | Build production bundle                                                      |
| `npm run typecheck`    | Run strict TypeScript check (`tsc --noEmit`)                                 |
| `npm run lint`         | Run ESLint                                                                   |
| `npm run format:check` | Verify Prettier formatting                                                   |
| `npm test`             | Run Vitest unit tests                                                        |
| `npm run test:e2e`     | Run Playwright E2E tests                                                     |
| `npm run review`       | Local CLI to inspect, approve, or reject staged changes in `staging_changes` |

## Data & Security Notes

- **Read-only public runtime** — Public pages and `/api/v1/models` never write to the database.
- **Hybrid publishing with guardrails** — Sync jobs (`scripts/sync-live.ts`, `scripts/sync-livebench.ts`, `/api/cron/sync`, `/api/webhooks/sync`) auto-publish safe updates (within `MAX_AUTO_PRICE_RATIO` and non-`$0` flips) with rollback snapshots and `audit_log` entries, while large price jumps, `$0` transitions, and risky changes stage into `staging_changes` for human review in `/admin` or `npm run review` (requires `DATABASE_WRITE_URL`).
- **Source attribution** — Pricing and benchmark entries record their source URL and check date; unverified values are clearly labeled rather than stamped with today's date.
