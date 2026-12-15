# DamnProof

Your AI wrote it. Now damn well prove it.

DamnProof is an open-source evidence linter for AI-generated Markdown research reports. It catches broken citations, missing citations, unsafe URL targets, exposed secrets, and policy gaps before a report reaches a customer.

## Two-minute local run

```bash
npm install
npm run check
npm run demo
```

The demo intentionally contains a conflicting number, a broken citation, a missing-citation claim, a fake token, and a localhost citation. Secrets are reported without printing their values.

## CLI

```bash
npx damnproof check ./report.md
npx damnproof check ./report.md --format json
npx damnproof check ./report.md --format sarif
```

Use `--offline` for deterministic local demonstrations. Automated tests use injected mock fetchers and never call arbitrary public URLs.

## Free core, paid operation

The local evaluator and developer-facing repository are free. DamnProof Cloud will charge for the recurring operation: private repositories, continuous pull-request checks, retained history, shared policies, alerts, higher limits, and team workflows.

DamnProof flags evidence gaps; it does not guarantee truth. Review the claim, source excerpt, and remediation before shipping important work.

## Project status

The standalone repository now contains the local evaluator, evidence/provider interfaces, Cloudflare API and evaluator foundations, GitHub webhook/check publishing flow, preview dashboard, billing adapter, rate limits, redacted logs, queue dead-letter configuration, CI, and operations documentation.

The public beta site is [damnproof.pages.dev](https://damnproof.pages.dev). It is a preview shell until the real GitHub App, tenant authentication, webhook secrets, model consent, and Square subscription configuration are supplied and tested. See [the security review](docs/security-review.md) and [operations runbook](docs/operations.md) for the exact release gate.
