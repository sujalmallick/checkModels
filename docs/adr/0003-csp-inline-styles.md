# ADR 0003: Content-Security-Policy & Inline Styles

- **Status**: Accepted (Report-Only phase)
- **Date**: 2026-12-11

## Context

`checkModels` uses Next.js App Router, Tailwind CSS, `next/font/google` (`Inter`, `Inter Tight`), and dynamic inline `style={{ ... }}` attributes in `OrbitView` (for 3D card `transform`, `opacity`, `width`, `height`, and brand surface colors) and `PriceCell` (log-scale bar width).

## Decision

1. Deploy `Content-Security-Policy-Report-Only` first via `middleware.ts` with:
   - `default-src 'self'`
   - `script-src 'self' 'nonce-<random>' 'strict-dynamic'` (no `unsafe-eval`)
   - `style-src 'self' 'unsafe-inline'` (required by existing `OrbitView` and `PriceCell` inline style props without breaking the UI Freeze)
   - `img-src 'self' data: blob:`
   - `font-src 'self' data:`
   - `connect-src 'self'`
   - `frame-ancestors 'none'`
   - `base-uri 'self'`
   - `form-action 'self'`
   - `object-src 'none'`
2. Verify visually via Playwright that zero UI regressions occur, monitor CSP violation reports in Report-Only mode, and only then promote to enforcing `Content-Security-Policy`.
