<div align="center">
  <img src="./app/icon.svg" alt="checkModels logo" width="72" height="72" />
  <h1>checkModels</h1>
  <p><strong>Stop guessing which AI model to ship.</strong></p>
  <p>
    A fast, minimal, source-verified AI model directory — compare real pricing, context windows, open weights, and independent benchmarks in seconds.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript Strict" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
    <img src="https://img.shields.io/badge/Drizzle_ORM-Postgres-C5F74F?style=flat-square&logo=drizzle&logoColor=121211" alt="Drizzle ORM" />
    <img src="https://img.shields.io/badge/Neon-Serverless_Postgres-00E599?style=flat-square&logo=postgresql&logoColor=121211" alt="Neon Postgres" />
    <img src="https://img.shields.io/badge/Vitest-Unit_Tests-6E9F18?style=flat-square&logo=vitest&logoColor=white" alt="Vitest" />
    <img src="https://img.shields.io/badge/Playwright-E2E-2EAD33?style=flat-square&logo=playwright&logoColor=white" alt="Playwright" />
  </p>

  <p>
    <a href="#-why-checkmodels">Why checkModels</a> ·
    <a href="#-what-you-get">Features</a> ·
    <a href="#-public-api">Public API</a> ·
    <a href="#-quick-start">Quick Start</a> ·
    <a href="#-security--trust">Security</a>
  </p>
</div>

---

## ⚡ Why checkModels?

Choosing an AI model shouldn't mean juggling ten pricing pages, stale spreadsheets, and mystery benchmark screenshots.

- **Real numbers, zero guesswork** — Every price and benchmark records its source URL and date. Unknown values stay `—`, never fabricated.
- **Built for decisions, not noise** — Go from broad discovery to a short list of up to 3 models with side-by-side winners, blended `3:1` costs, and shareable URLs.
- **Open weights & cloud APIs, side by side** — Compare flagship API models alongside self-hosted open-weights releases, complete with local memory estimates and Ollama / vLLM snippets.
- **Fast at launch-day scale** — Read-only public runtime backed by pre-rendered Next.js pages, tag-based cache invalidation, `ETag`/`304`, and Postgres on Neon.

---

## ✨ What You Get

| Experience                            | What it helps you do                                                                                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **3D Orbit & Grid**                   | Discover active flagship models in an interactive, keyboard- and touch-friendly ring — or switch to Grid for a quick visual scan.                                               |
| **Model List & Smart Search**         | Filter instantly by lab, open weights, context window, modalities, and natural queries like `under $5/1m` or `open weights 128k vision`. Export filtered slices to CSV or JSON. |
| **D3 Analytics Lenses**               | Plot models across `Memory` (blended price vs. context window), `Value`, `Speed`, and `Benchmark cost` — with value frontier highlighting, hover peeks, and pin-to-compare.     |
| **Side-by-Side Compare (`/compare`)** | Compare up to 3 models across pricing, cached input, context, access, and aligned benchmarks. Press **`C`** from anywhere, or copy a clean Markdown table for PRs and docs.     |
| **Workload Cost Calculator**          | Estimate real monthly spend for chat, coding, and high-volume workloads on every model page — no mental napkin math.                                                            |
| **Migration Finder & Setup**          | Find cheaper or newer drop-in alternatives, copy API IDs in one click, and grab ready-to-run API, Ollama, or vLLM snippets.                                                     |
| **Model Picker (`/use/*`)**           | Narrow down coding agents, cheapest high-volume, long-context (`1M+`), or self-hosted models with plain-English recommendations.                                                |
| **Benchmarks & Glossary**             | Separate **Independent** (e.g. LiveBench) from **Lab-reported** scores with clear methodology, plus a searchable plain-English glossary.                                        |
| **Changelog & RSS (`/changelog`)**    | Track launches, price changes, and deprecations via web or `/rss.xml`.                                                                                                          |

---

## 🏗 Architecture at a Glance

```text
READ PATH (public traffic — never writes to Postgres)
Browser --> CDN / Edge Cache --> Next.js 16 (ISR, tag revalidation)
                                   |
                                   v (on cache miss)
                              Neon PostgreSQL (read-only)

WRITE PATH (cron, signed webhooks, or CLI)
Sync Pipelines (OpenRouter, Artificial Analysis, LiveBench)
  --> Zod + SSRF allowlist + drift guards
  --> safe updates auto-publish with publish_snapshots & audit_log
  --> large jumps / $0 flips / risky changes --> staging_changes (/admin review)
  --> immediate tag revalidation (models:public, company:{slug}, model:{slug})
```

Deep dive: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) · [docs/RUNBOOK.md](./docs/RUNBOOK.md) · [docs/SECURITY.md](./docs/SECURITY.md)

---

## 🔌 Public API

Read-only, rate-limited (`60 req/min/IP`), cached (`s-maxage=300`), and `ETag`-enabled. Artificial Analysis-licensed metrics are strictly excluded from public JSON/CSV exports.

```bash
# List and filter models
curl "https://checkmodels.dev/api/v1/models?open_weights=true&max_output_price=2"

# Inspect append-only price, score, and changelog history for a model
curl "https://checkmodels.dev/api/v1/models/claude-sonnet-4/history?type=all&limit=50"

# Static JSON snapshot
curl "https://checkmodels.dev/data/models.json"
```

---

## 🛠 Tech Stack

| Layer                  | Technology                                                                  |
| ---------------------- | --------------------------------------------------------------------------- |
| **Framework**          | Next.js 16 (App Router, Turbopack, React 19)                                |
| **Language**           | TypeScript (strict mode)                                                    |
| **Styling**            | Tailwind CSS v4, custom theme tokens, `Inter` & `Inter Tight` (`next/font`) |
| **Data & Validation**  | PostgreSQL (Neon serverless), Drizzle ORM, Zod                              |
| **Charts & Search**    | `d3-scale`, `d3-delaunay`, `d3-zoom`, `d3-selection`, MiniSearch            |
| **Quality & Security** | Vitest, Playwright, ESLint, Prettier, CodeQL, Gitleaks, GitHub Actions      |

---

## 🚀 Quick Start

1. **Configure environment variables:**

   ```bash
   cp .env.example .env.local
   ```

   Set `DATABASE_URL` (pooled Neon URL) and `DATABASE_URL_UNPOOLED` (migrations). Add `DATABASE_WRITE_URL` when running local sync or review commands.

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Migrate and seed Postgres:**

   ```bash
   npm run db:migrate
   npm run db:seed
   ```

4. **Launch locally:**

   ```bash
   npm run dev
   ```

### Scripts

| Command                | Description                                                |
| ---------------------- | ---------------------------------------------------------- |
| `npm run dev`          | Start the local Next.js dev server                         |
| `npm run build`        | Build the production bundle                                |
| `npm run start`        | Start the production server                                |
| `npm run typecheck`    | Run strict TypeScript checks (`tsc --noEmit`)              |
| `npm run lint`         | Run ESLint                                                 |
| `npm run format:check` | Check Prettier formatting                                  |
| `npm test`             | Run Vitest unit tests                                      |
| `npm run test:e2e`     | Run Playwright end-to-end tests                            |
| `npm run db:generate`  | Generate Drizzle SQL migrations                            |
| `npm run db:migrate`   | Apply Drizzle SQL migrations                               |
| `npm run db:seed`      | Run idempotent, transactional fill-only seed               |
| `npm run db:sync`      | Sync live model specs & pricing from upstream APIs         |
| `npm run review`       | Inspect, approve, or reject `staging_changes` from the CLI |

---

## 🛡 Security & Trust

- **Read-only public runtime** — Pages and `/api/v1/*` endpoints never write to the database.
- **Hybrid publishing with guardrails** — Safe updates auto-publish with append-only `publish_snapshots` (one-click rollback in `/admin`) and `audit_log` trails; large price jumps (`>3x`), `$0` flips, price wipes, and risky changes gate into `staging_changes`.
- **Hardened by default** — Enforcing CSP (dev-only `unsafe-eval`), strict HSTS/`nosniff`/`DENY` headers, `same-origin` CSRF checks, HMAC-SHA256 signed webhooks with canonical replay deduplication, bounded streaming body reads, parameterized Drizzle queries, SSRF host/IPv6 allowlists, CSV formula-injection neutralization, and Upstash-backed rate limiting.
- **Continuous scanning** — Every PR runs TypeScript, ESLint, Prettier, Vitest, production build, CodeQL, Gitleaks secret scanning, and `npm audit`.

---

## 📄 Contributing & Docs

- Architecture: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- Operations & recovery: [docs/RUNBOOK.md](./docs/RUNBOOK.md)
- Threat model & security: [docs/SECURITY.md](./docs/SECURITY.md)
- Disclosure policy: [SECURITY.md](./SECURITY.md)

<div align="center">
  <br />
  <sub>Built with focus by <a href="https://github.com/sujalmallick">@sujalmallick</a> · Fast, honest, and easy to compare.</sub>
</div>
