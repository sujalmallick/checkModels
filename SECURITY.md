# Security Policy

## Supported Versions

| Version / Branch    | Supported        |
| ------------------- | ---------------- |
| `main` (Production) | Yes              |
| Other branches      | Best-effort only |

## Reporting a Vulnerability

If you discover a security vulnerability in **checkModels**, please report it **privately** rather than opening a public GitHub issue:

- **Private Security Advisory:** https://github.com/sujalmallick/checkModels/security/advisories/new
- **In-Scope:** Public web app (`/` and subpages), `/api/v1/models`, `/api/v1/models/[slug]/history`, `/data/models.json`, `/admin`, `/api/admin/*`, and `/api/cron/*` / `/api/webhooks/*` sync pipelines.
- **Response Target:** Acknowledgement within **48 hours**, triage & severity assessment within **5 business days**, and a coordinated fix timeline once confirmed.

## Responsible Disclosure Rules

- Do **not** run automated scanners, load tests, or brute-force attacks against the live production site.
- Do **not** access, modify, or exfiltrate non-public data or attempt to bypass rate limits or admin authentication.
- Never include live secrets, tokens, or connection strings in any report or pull request.
