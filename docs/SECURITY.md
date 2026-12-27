# Threat Model & Security Architecture (`checkModels`)

## 1. Assets to Protect

1. **Published Model Data Integrity**: Prices, context windows, licenses, and benchmark scores (`companies`, `models`, `prices`, `scores`, `sources`). Incorrect prices mislead developers; tampered data damages trust.
2. **Admin Review & Publish Authority**: `/admin` and `/api/admin/*` endpoints that approve/reject `staging_changes`, append `prices`, trigger `changelog` entries, and execute rollbacks.
3. **Database & Third-Party Credentials**: `DATABASE_URL`, `DATABASE_WRITE_URL`, `SESSION_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ADMIN_GITHUB_ID`, `CRON_SECRET`, `WEBHOOK_SECRET`, `REVALIDATE_SECRET`, `UPSTASH_REDIS_REST_TOKEN`, `AA_API_KEY`.
4. **Site Availability**: Serving spiky launch-day traffic (~120+ req/s) without exhausting Postgres connections or serverless quotas.

## 2. Entry Points

- **Public Read Pages**: `/`, `/c/[company]`, `/m/[model]`, `/use/[usecase]`, `/benchmarks`, `/compare`, `/changelog`, `/rss.xml`, `/sitemap.xml`.
- **Public Read-Only JSON API**: `/api/v1/models`, `/api/v1/models/[slug]/history`, `/data/models.json`.
- **Admin & Auth Endpoints**: `/admin`, `/api/admin/*`, `/api/auth/*` (GitHub OAuth).
- **Scheduled / Webhook / CLI Sync**: `/api/cron/sync`, `/api/webhooks/sync`, `scripts/sync-live.ts`, `scripts/sync-livebench.ts`, and `lib/sync/*` fetching allowlisted external APIs.

## 3. Threat Actors, Impact & Mitigations

| Threat / Attacker                       | Entry Point                                | Potential Impact                                                                             | Mitigation                                                                                                                                                                                                                                   |
| --------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unauthenticated / unauthorized user** | `/admin`, `/api/admin/*`                   | Unauthorized price edits, cache poisoning, malicious publish                                 | GitHub OAuth + numeric `ADMIN_GITHUB_ID` allowlist checked in `proxy.ts` AND inside every server page/route handler; HMAC-SHA256 `httpOnly`/`SameSite=Lax`/`Secure` 4-hour cookies; `Cache-Control: no-store`; `noindex`; `audit_log` table. |
| **CSRF attacker**                       | `/api/admin/*`                             | Tricking logged-in admin into approving/rolling back a change                                | Origin/Referer verification on state-changing admin requests + `SameSite=Lax`/`Strict` session cookies.                                                                                                                                      |
| **Scraper / DDoS flood**                | `/api/v1/models`, `/data/models.json`      | Bandwidth exhaustion, serverless cost spike                                                  | CDN `Cache-Control` (`s-maxage=3600, stale-while-revalidate=86400`), `ETag`/`304`, Upstash Redis rate limiting (60 req/min/IP → `429`), response size cap.                                                                                   |
| **SSRF / hostile upstream payload**     | Ingestion fetcher                          | Probing internal cloud metadata (`169.254.169.254`), loopback, or XSS/control-char injection | Fixed hostname allowlist (`openrouter.ai`), HTTPS-only, private/loopback/link-local IP blocklist, redirect host verification, timeouts, max payload size, strict Zod validation, control-char stripping, `staging_changes` human gate.       |
| **XSS / HTML / JSON-LD injection**      | `/m/[model]`, `/changelog`                 | Script execution in visitor browsers                                                         | React auto-escaping, no raw HTML rendering, `safeJsonLdStringify()` escaping `<`/`>`/`&`, and enforcing `Content-Security-Policy` headers via `proxy.ts` and `next.config.ts` (see `docs/adr/0006-csp-strategy.md`).                         |
| **SQL injection**                       | API query params / DB writes               | Data exfiltration or corruption                                                              | Drizzle ORM parameterized queries only + strict Zod validation rejecting unknown fields.                                                                                                                                                     |
| **Supply-chain / secret leak**          | `npm` dependencies, GitHub Actions, `.env` | Credential theft or malicious CI execution                                                   | Committed `package-lock.json`, `npm ci`, Dependabot, `npm audit`, pinned action SHAs, read-only `GITHUB_TOKEN` permissions, `gitleaks`, CodeQL.                                                                                              |
