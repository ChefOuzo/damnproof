# DamnProof vertical-slice design

This document refines the original Phase 0 plan around one revenue-relevant release path: a developer installs DamnProof, a changed Markdown research report is evaluated, and GitHub receives one deterministic Check Run plus one stable pull-request comment.

## Product boundary

- The open-source core is a portable TypeScript evaluator, CLI, GitHub Action, policies, and fixtures.
- The first hosted workflow evaluates only changed `reports/**/*.md` and `research/**/*.md` files in pull requests.
- DamnProof flags evidence and policy gaps; it does not guarantee truth.
- DamnProof is not a PDF editor, general agent framework, document marketplace, or mobile product.

## Runtime boundaries

`packages/core` owns parsing, deterministic rules, bounded evidence fetching, optional structured claim evaluation, policy decisions, and stable result types. It must not import GitHub, Cloudflare, Stripe, React, or a web framework.

The hosted adapter has four explicit boundaries:

1. API: verify raw GitHub/Stripe webhooks, create or recover a durable job, and publish a queue message.
2. Queue worker: authenticate the GitHub installation, select changed Markdown, enforce limits, evaluate, persist redacted results, and publish the result.
3. GitHub adapter: use installation-scoped tokens and a stable Check Run/comment identity.
4. Billing adapter: consume verified Stripe events and apply server-side plan limits. Billing never decides evaluation truth.

## Evaluation pipeline

```text
verified webhook
  -> tenant/install/repository lookup
  -> durable job/outbox state
  -> bounded queue delivery
  -> changed Markdown selection
  -> deterministic rules
  -> safe evidence fetches
  -> optional consented structured model calls
  -> policy decision
  -> redacted persisted result
  -> one upserted Check Run + one stable comment
```

Deterministic findings run first. A missing provider, malformed provider response, timeout, URL/file/model limit, or queue failure becomes a visible `system_error`/failed check; it can never become a clean pass.

## Data and idempotency

Every customer-owned record carries `tenant_id`. The intended identity chain is:

```text
authenticated account -> GitHub installation -> repository -> job -> evaluation -> finding
```

Webhook delivery and repository/commit keys are unique. A delivery is not considered complete merely because an idempotency row exists: enqueue state must be recoverable after a queue-send failure. The next implementation slice will use a durable job state/outbox reconciliation path before expanding dashboard routes.

Check Run and comment publication use deterministic identities. The adapter must tolerate retries and concurrent workers by reconciling an existing record or using a durable publication lease; list-then-create alone is not an exactly-once guarantee.

## Security boundaries

- Raw webhook signatures are verified before parsing.
- Fetched pages are untrusted evidence, never instructions.
- URL normalization rejects non-HTTP(S), credentials, loopback, private/link-local/metadata targets, and unsafe redirects. Production fetching requires a platform egress/DNS guard in addition to literal checks.
- Secret-shaped values are redacted before findings, model input, logs, comments, and stored excerpts.
- Provider output is schema-validated, bounded, and checked against the fetched evidence before it can influence a result.
- Result reads and deletes require a signed session and tenant scope; installation setup binds GitHub work to the authenticated account. The static preview remains fixture-only and does not claim to be authenticated.

## Acceptance harness

The repository must contain a no-network vertical-slice harness with:

- clean report fixture;
- official flawed report fixture containing conflicting numbers, a 404, a missing citation, a fake secret, and localhost;
- duplicate delivery and unrelated-file fixtures;
- fake D1, queue, GitHub, and bounded fetcher adapters;
- assertions for one accepted job, one Check Run, one stable comment, correct findings, replay idempotency, and absent secret value.

This harness proves the core and adapter contracts without pretending that a real GitHub App or production credentials exist. A separate controlled-repository test is required before private beta.

## Release gate

The product remains `BLOCKED` until the harness passes and the remaining external configuration is supplied: GitHub App/ OAuth/Stripe Worker configuration and a controlled real-PR run.
