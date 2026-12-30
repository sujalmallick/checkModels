# Contributing to checkModels

Thank you for helping keep **checkModels** accurate, fast, and honest!

## Ways to Contribute

1. **Report stale or missing model data** — Use the **Model / Pricing Correction** issue template and include an official provider link (pricing page, release blog post, or API docs).
2. **Report bugs or UI issues** — Include reproduction steps, browser/device, and screenshots if relevant.
3. **Submit a Pull Request** — Keep PRs focused, follow existing conventions, and run all checks before opening a PR.

## Local Development Setup

```bash
git clone https://github.com/sujalmallick/checkModels.git
cd checkModels
cp .env.example .env.local
npm install
npm run dev
```

Before submitting a PR, verify:

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
```

## Data Provenance & Security Rules

- **Never guess missing numbers**: Unknown pricing, context windows, or benchmark scores must stay `null` (`—` in UI).
- **Source attribution required**: Every price or benchmark change must include a verifiable primary or official source URL and date.
- **No secrets**: Never commit `.env*`, API keys, tokens, or database connection strings.
- **Public API contract**: Never expose Artificial Analysis proprietary index scores in `/api/v1/*`, `/data/models.json`, or unapproved public routes.

## Contributor License Agreement (CLA)

checkModels is licensed under the **PolyForm Noncommercial License 1.0.0** (see [LICENSE](./LICENSE)).

By submitting a pull request, patch, or other contribution to this repository, you agree that:

1. Your contribution is your original work and you have the legal right to submit it.
2. You grant **Sujal Mallick** (the project owner) a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, reproduce, modify, distribute, sublicense, and re-license your contribution — including for commercial and ad-supported operation of checkModels.
3. Your contribution remains licensed to third parties under the repository's [LICENSE](./LICENSE).
