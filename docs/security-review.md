# DamnProof security review

Review status: foundation review completed 2026-12-15. This is an engineering review of the current repository, not a penetration test or a claim of production readiness.

## Verified in code and tests

- GitHub webhook requests verify the raw-body HMAC before JSON parsing.
- GitHub delivery IDs and repository/commit keys are deduplicated.
- Stripe webhook requests have a bounded body, timestamped signature verification, and event idempotency.
- Fetched evidence is treated as untrusted data. The safe fetcher blocks loopback/private targets, limits redirects and response size, sanitizes HTML, and records a content hash.
- Provider output is schema-validated and bounded by model-call and response limits.
- Findings and logs redact credential-shaped values; structured logs bound string, object, and array size.
- API requests have an in-memory rate limiter, bounded request bodies, CORS restrictions, request IDs, and generic internal errors.
- Queue messages are schema-validated and retry into configured Cloudflare dead-letter queues after bounded attempts.
- The core evaluator has no dependency on GitHub, Cloudflare, Stripe, React, or a model provider.

## Not yet verified or still required

- GitHub App registration, webhook secret, App ID, and private key are not configured in this repository. The live PR acceptance test cannot pass until the owner supplies and configures those values.
- The API now has fail-closed HMAC session verification plus tenant-scoped result list/delete routes, and the worker has redacted result persistence. A real identity/session issuer, account-to-installation binding, uninstall cleanup, and cross-tenant integration test are still required; the static preview does not claim to be authenticated.
- Stripe price IDs, production webhook secret, checkout flow, cancellation behavior, and plan-limit enforcement against real billing events still require controlled integration testing.
- Model provider credentials and explicit per-tenant consent are not configured. The deterministic path remains the safe default.
- The current in-memory API rate limiter is per Worker isolate, not a global account-wide limiter. It is a burst safeguard, not an abuse-prevention or quota system.
- Deployment and rollback procedures are documented, but backup restoration and DLQ replay have not been exercised against customer data.
- No independent penetration test, dependency remediation campaign, or formal privacy/legal review has been completed.

## Release gate

Do not call DamnProof private-beta ready until the following are demonstrated in preview and then a controlled production repository:

1. A flawed pull request produces exactly one Check Run and one stable comment.
2. The Check Run contains the wrong number, 404 citation, missing citation, fake secret, and localhost finding without leaking the secret value.
3. Replayed webhook deliveries do not create duplicate jobs or comments.
4. An authenticated tenant can read and delete only its own results.
5. A failed evaluation reaches the DLQ after bounded retries and can be safely investigated.
6. Billing events update the intended tenant and enforce the configured plan limits.
