# ADR 0006: Content-Security-Policy (CSP) Strategy

- **Status**: Accepted (enforced via `proxy.ts` and `next.config.ts`)
- **Date**: 2026-12-26

## Context

Static and ISR pages (`/` `5m`, `/benchmarks` `5m`, `/compare` `5m`, `/c/[company]` `5m`, `/m/[model]` `5m`, `/use/[usecase]` `5m`, `/changelog` `5m`, `/glossary`) are prerendered at build time without a per-request nonce. Enforcing a nonce-based CSP would either break Next.js hydration scripts or force every page onto `force-dynamic`, adding Neon read load and TTFB.

## Decision

1. **HTML/page routes (`proxy.ts`):** Enforce a host-based `Content-Security-Policy` preserving static/ISR caching:
   - `default-src 'self'`
   - `script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com`
   - `style-src 'self' 'unsafe-inline'`
   - `img-src 'self' data: blob:`
   - `font-src 'self' data:` (Next.js self-hosts `Inter` and `Inter_Tight`)
   - `connect-src 'self' https://va.vercel-scripts.com https://vitals.vercel-insights.com`
   - `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`
2. **API / JSON / RSS routes (`next.config.ts`):** Because `proxy.ts` matcher excludes `/api/`, `/data/`, and `/rss.xml`, `next.config.ts` attaches `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` directly to `/(api|data)/:path*` and `/rss.xml`.

## Trade-offs

- `'unsafe-inline'` remains in `script-src` and `style-src` to preserve ISR without experimental SRI hashing; `unsafe-eval`, third-party script CDNs, framing, plugins, and form hijacking are all blocked.
- Revisit experimental SRI hash-based CSP (`experimental.sri.algorithm: 'sha256'`) once stable in Next.js + Turbopack.
