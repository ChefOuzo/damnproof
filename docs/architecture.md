# DamnProof architecture

## Boundary

The evaluator must not import GitHub, Cloudflare, Square, React, or a web framework. It accepts files, policy, and provider/fetcher interfaces and returns typed findings and an evaluation result.

## Phases

1. Local deterministic engine: Markdown parsing, line mapping, citations, secrets, unsafe URLs, missing citations, required sections, duplicate citations, JSON and SARIF.
2. Evidence and providers: safe fetching, claim extraction, mock provider, strict structured output, confidence and budget controls.
3. Cloud foundation: Pages site, Workers API, GitHub webhook verification, Queues, D1 metadata/results, and optional R2 artifacts.
4. Self-serve onboarding: GitHub sign-in, App installation, repository/policy settings, retention, consent, results and deletion.
5. Billing: Square source of truth, server-side limits, usage counters, and paid plans.
6. Private beta hardening: redacted logs, metrics, rate limits, dead-letter inspection, backups, rollback, and incident procedures.

## Security invariants

- Verify GitHub signatures before parsing webhook bodies.
- Deduplicate by delivery ID and repository/commit key.
- Treat fetched pages as untrusted data, never instructions.
- Block localhost, loopback, link-local, private-network, and credential-bearing targets.
- Never log secrets, raw private documents, provider keys, authorization tokens, or full fetched pages.
- A timeout, limit breach, or provider error must never appear as a clean pass.
- Enforce tenant authorization on every stored result.
