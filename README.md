<div align="center">
  <img src="./app/icon.svg" alt="checkModels logo" width="76" height="76" />
  <h1>checkModels</h1>
  <p><strong>Pick the right AI model in 30 seconds — not 10 browser tabs.</strong></p>
  <p>
    A fast, minimal, source-verified directory for developers comparing LLM pricing, context windows, real workload bills, open weights, and independent benchmarks.
  </p>

  <p>
    <a href="https://checkmodels.vercel.app"><strong>Launch checkModels &rarr;</strong></a> ·
    <a href="https://checkmodels.vercel.app/compare">Compare 4 Models</a> ·
    <a href="https://checkmodels.vercel.app/benchmarks">Benchmarks</a> ·
    <a href="https://checkmodels.vercel.app/use/coding-agents">Use Cases</a> ·
    <a href="#-public-api">Public API</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Live-checkmodels.vercel.app-f4f1ea?style=flat-square&labelColor=121211" alt="Live app" />
    <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript Strict" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
    <img src="https://img.shields.io/badge/Neon-Postgres-00E599?style=flat-square&logo=postgresql&logoColor=121211" alt="Neon Postgres" />
  </p>
</div>

---

## Why developers use checkModels

Comparing models today usually means juggling five pricing pages, guessing how caching or reasoning tokens blow up your bill, and trusting random leaderboard screenshots.

**checkModels cuts straight to the decision:**

- **Honest numbers, backed by sources** — Every price and benchmark shows where it came from and when it was checked. Missing data stays blank instead of guessed. **Independent** scores (e.g. LiveBench) are clearly separated from **Lab-reported** claims.
- **No hype, no login wall** — Open the site, search in plain English, compare up to 4 models side by side, and paste a clean Markdown table straight into your PR or team Slack.
- **Estimate the bill you'll actually pay** — Model real chat, coding-agent, and bulk workloads with **reasoning-token overhead**, **prompt cache writes (`1.25×`)**, and **batch discounts (`-50%`)**.
- **Cloud APIs and open weights together** — Weigh closed frontier models against self-hosted releases with VRAM estimates, ready-to-copy **Direct Provider vs. OpenRouter** snippets, and Ollama / vLLM commands.

---

## What you can do

| Feature                                                                                                                                      | Why it helps                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **[Interactive 3D Orbit](https://checkmodels.vercel.app)**                                                                                   | Browse active models across tracked AI labs in a calm, keyboard- and touch-friendly ring — zero clutter.                                                                                                               |
| **[Model List & Smart Search](https://checkmodels.vercel.app/?view=list&company=all)**                                                       | Start on **All labs**, filter by **minimum Intelligence Index** so "cheapest" doesn't mean "worst," search with queries like `under $5/1m` or `open weights 128k vision`, and export to CSV or JSON.                   |
| **[D3 Analytics](https://checkmodels.vercel.app/?view=explore)**                                                                             | Explore models across **Value**, **Memory** (blended price vs. context window), and **Speed** lenses — with Pareto frontier labels, hover peeks, and direct compare links.                                             |
| **[Side-by-Side Compare (`/compare`)](https://checkmodels.vercel.app/compare)**                                                              | Compare up to **4 models** with lab filtering, aligned benchmarks, shareable URLs (including workload settings), and one-click **Copy Markdown** with source links and checked dates. Press **`C`** from anywhere.     |
| **Workload Cost Calculator**                                                                                                                 | Stop doing napkin math. Tune input/output ratios, cache hit rate, cache-write multiplier, reasoning-token overhead, and batch mode on every model page or comparison.                                                  |
| **Drop-In Alternatives & API Setup**                                                                                                         | Find cheaper replacements that preserve your modalities and context window, copy API IDs in one click, and switch between **Direct Provider** and **OpenRouter** code snippets (plus Ollama / vLLM when open weights). |
| **[Use-Case Guides (`/use/*`)](https://checkmodels.vercel.app/use/coding-agents)**                                                           | Jump straight to curated picks for **coding agents**, **cheapest high-volume**, **run it yourself**, and **long context (`1M+`)** — with an interactive blended-budget picker.                                         |
| **[Benchmarks (`/benchmarks`)](https://checkmodels.vercel.app/benchmarks)**                                                                  | Browse ranked **LiveBench** (Apache-2.0) categories and standardized metrics with explicit `0–100` scaling, measurement dates, and source links.                                                                       |
| **[Glossary (`/glossary`)](https://checkmodels.vercel.app/glossary) & [Changelog (`/changelog`)](https://checkmodels.vercel.app/changelog)** | Look up plain-English terms inline, and track **releases**, **price changes** (blended `%` deltas), and **deprecations** — or subscribe via [`/rss.xml`](https://checkmodels.vercel.app/rss.xml).                      |

---

## Public API

Use checkModels data in your own scripts, dashboards, or CI checks — read-only, CDN-cached (`s-maxage=300`), `ETag`/`304`-enabled, and rate-limited (`60 req/min/IP`).

```bash
# Filter active open-weights models under $2/1M output
curl "https://checkmodels.vercel.app/api/v1/models?open_weights=true&max_output_price=2"

# Read append-only price, score, and changelog history for a model
curl "https://checkmodels.vercel.app/api/v1/models/claude-sonnet-4/history?type=all&limit=50"

# Subscribe to launches, price changes, and deprecations
curl "https://checkmodels.vercel.app/rss.xml"
```

_(Note: Artificial Analysis–licensed metrics are excluded from public JSON/CSV exports and `/api/v1/*` responses pending license terms.)_

---

## Built for speed & trust

```text
PUBLIC TRAFFIC (read-only)
Browser --> Vercel Edge / CDN --> Next.js 16 (cached + ETag) --> Neon Postgres

DATA INGESTION (scheduled cron, signed webhooks, or review UI)
OpenRouter + LiveBench (Apache-2.0) + optional Artificial Analysis
  --> strict Zod validation, SSRF allowlist & drift guards
  --> safe updates publish with snapshots & rollback trail
  --> large price swings (>3x), $0 flips & risky changes wait in staging review
```

- **Read-only public surface** — Public pages and API routes never write to the database.
- **No silent bad data** — Automated syncs validate schemas, guard against `>3×` price jumps and `$0` flips, and support one-click snapshot rollback.
- **Hardened by default** — Enforcing CSP, HSTS/`nosniff`/`DENY` headers, `same-origin` CSRF checks, HMAC-signed webhooks with replay deduplication, Redis-backed rate limiting, parameterized Drizzle queries, and CSV formula-injection protection.
- **Automated checks** — CI runs strict TypeScript, ESLint, Prettier, Vitest, production builds, CodeQL, Gitleaks, and dependency audits.

---

## Tech Stack

| Layer                        | Technology                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| **App & UI**                 | Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict), Tailwind CSS v4 |
| **Database & Rate Limiting** | PostgreSQL (Neon serverless), Drizzle ORM, Zod, Upstash Redis                      |
| **Visualizations & Search**  | `d3-scale`, `d3-delaunay`, `d3-zoom`, `d3-selection`, MiniSearch                   |
| **Hosting & Quality**        | Vercel, Vitest, Playwright, ESLint, Prettier, CodeQL, Gitleaks                     |

---

## Run Locally

```bash
git clone https://github.com/sujalmallick/checkModels.git
cd checkModels
cp .env.example .env.local   # fill in your own local dev values
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

### Common Scripts

| Command                | Description                        |
| ---------------------- | ---------------------------------- |
| `npm run dev`          | Start the local dev server         |
| `npm run build`        | Build the production bundle        |
| `npm run typecheck`    | Run `tsc --noEmit`                 |
| `npm run lint`         | Run ESLint                         |
| `npm run format:check` | Verify Prettier formatting         |
| `npm test`             | Run Vitest unit tests              |
| `npm run test:e2e`     | Run Playwright end-to-end tests    |
| `npm run db:migrate`   | Apply Drizzle SQL migrations       |
| `npm run db:seed`      | Run the idempotent fill-only seed  |
| `npm run db:sync`      | Sync live model specs and pricing  |
| `npm run review`       | Review staged changes from the CLI |

---

## Documentation & Security

- [Architecture](./docs/ARCHITECTURE.md)
- [Operations & Recovery Runbook](./docs/RUNBOOK.md)
- [Security & Threat Model](./docs/SECURITY.md)
- [Vulnerability Disclosure](./SECURITY.md)

<div align="center">
  <br />
  <p><strong>Compare clearly. Estimate honestly. Ship faster.</strong></p>
  <sub>Built by <a href="https://github.com/sujalmallick">@sujalmallick</a> · <a href="https://checkmodels.vercel.app">checkmodels.vercel.app</a></sub>
</div>
