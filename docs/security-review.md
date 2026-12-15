# DamnProof security review

Review status: foundation review completed 2026-12-15. This is an engineering review of the current repository, not a penetration test or a claim of production readiness.

## Verified in code and tests

- GitHub webhook requests verify the raw-body HMAC before JSON parsing.
- GitHub delivery IDs and repository/commit keys are deduplicated.
- Square webhook requests have a bounded body, HMAC signature verification against the configured notification URL, and event idempotency.
- Fetched evidence is treated as untrusted data. The safe fetcher blocks loopback/private targets, limits redirects and response size, sanitizes HTML, and records a content hash.
- Provider output is schema-validated and bounded by model-call and response limits.
- Findings and logs redact credential-shaped values; structured logs bound string, object, and array size.
- API requests have an in-memory rate limiter, bounded request bodies, CORS restrictions, request IDs, and generic internal errors.
- Queue messages are schema-validated and retry into configured Cloudflare dead-letter queues after bounded attempts.
- The core evaluator has no dependency on GitHub, Cloudflare, Square, React, or a model provider.

## Not yet verified or still required

- Wrangler name-only inspection confirms the GitHub/session/evaluator names are present, but the required Square names are absent in both production and preview. The live paid acceptance test cannot pass until the owner configures the exact names in `docs/handoff/production-config.md` and `docs/handoff/square.md`.
- The API now has a fail-closed signed GitHub OAuth/session issuer, cookie or bearer verification, tenant-scoped result list/delete routes, installation setup binding, and uninstall handling. A real controlled identity flow and cross-tenant integration test still remain required; the static preview is not itself authenticated.
- Square access credentials, subscription-plan variation IDs, checkout flow, cancellation behavior, and plan-limit enforcement against real billing events still require controlled integration testing.
- Model provider credentials and explicit per-tenant consent are not configured or required for the deterministic acceptance fixture. The deterministic path remains the safe default.
- The current in-memory API rate limiter is per Worker isolate, not a global account-wide limiter. It is a burst safeguard, not an abuse-prevention or quota system.
- Deployment and rollback procedures are documented, but backup restoration and DLQ replay have not been exercised against customer data.
- No independent penetration test, dependency remediation campaign, or formal privacy/legal review has been completed.
- `npm audit --omit=dev` is clean. The full audit still reports development-tooling vulnerabilities through the direct `vitest` dependency (2 critical, 1 high, 3 moderate in the current lockfile); this does not affect the production Worker dependency set, but it remains a CI/toolchain remediation item tracked by Dependabot.

## Release gate

Do not call DamnProof private-beta ready until the following are demonstrated in preview and then a controlled production repository:

1. A flawed pull request produces exactly one Check Run and one stable comment.
2. The Check Run contains the wrong number, 404 citation, missing citation, fake secret, and localhost finding without leaking the secret value.
3. Replayed webhook deliveries do not create duplicate jobs or comments.
4. An authenticated tenant can read and delete only its own results.
5. A failed evaluation reaches the DLQ after bounded retries and can be safely investigated.
6. Billing events update the intended tenant and enforce the configured plan limits.
