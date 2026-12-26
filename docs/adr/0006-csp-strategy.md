# ADR 0006: Content-Security-Policy (CSP) Strategy

- **Status**: Proposed (awaiting Vercel Preview prototype verification)
- **Date**: 2026-12-13

## Context

Currently `middleware.ts` generates a per-request random `nonce` and emits `Content-Security-Policy-Report-Only`:

- `script-src 'self' 'nonce-<uuid>' 'strict-dynamic' https://va.vercel-scripts.com`
- `style-src 'self' 'unsafe-inline'`
- `img-src 'self' data: blob:`
- `font-src 'self' data:`
- `connect-src 'self' https://va.vercel-scripts.com https://vitals.vercel-insights.com`

Evidence from `next build` shows `83` pages are prerendered as static/ISR (`/` `5m`, `/benchmarks` `1h`, `/compare` `1h`, `/c/[company]` `1h`, `/m/[model]` `5m`, `/use/[usecase]` `1h`, `/glossary`). Because static/ISR HTML is generated at build time without the per-request `nonce`, enforcing the current nonce policy would break Next.js hydration scripts on all static/ISR pages.

## Options Compared

### (a) Experimental SRI Hash-Based CSP (`experimental.sri.algorithm: 'sha256'`)

- **Pros**: Allows static/ISR pages to remain statically cached while enforcing strict `script-src` hashes without `'unsafe-inline'`.
- **Cons**: Experimental in Next.js 16 + Turbopack; third-party scripts (`https://va.vercel-scripts.com`) and dynamic inline scripts still require careful hash/allowlist handling.

### (b) CSP Without Nonces and Without `unsafe-eval`

- **Pros**: Works with all static/ISR pages without forcing dynamic rendering; blocks `eval()` (`unsafe-eval` omitted), `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`.
- **Cons**: Next.js static hydration scripts require either `'unsafe-inline'` or build-time hashes in `script-src` (unless paired with SRI hashes). `next/font/google` (`Inter`, `Inter_Tight`) self-hosts fonts at build time, so `font-src 'self' data:` is sufficient. Vercel Analytics requires `https://va.vercel-scripts.com` (`script-src`) and `https://vitals.vercel-insights.com` (`connect-src`).

### (c) Per-Request Nonces with Dynamic Rendering (`export const dynamic = 'force-dynamic'`)

- **Pros**: Strictest `script-src 'nonce-...' 'strict-dynamic'` without `'unsafe-inline'`.
- **Cons**: Eliminates static/ISR caching on all `83` pages, increasing TTFB, Postgres read load, and Neon compute wakeups on every page view.

## Decision & Next Step

Keep `Content-Security-Policy-Report-Only` in `middleware.ts` for now. Test option (a) / (b) on a separate Vercel Preview branch, browse every route, and collect all `Content-Security-Policy-Report-Only` violation reports before switching to enforcing `Content-Security-Policy`.
