# DamnProof operations runbook

This runbook covers the standalone `damnproof` repository and its Cloudflare preview/production resources. It is intentionally conservative: a green local check is not permission to change production.

## Local verification

```bash
npm ci
npm run check
npm run build
git diff --check
```

The CLI demo is expected to report policy failures because `examples/reports/flawed-report.md` is intentionally flawed.

## Cloudflare inspection

Use the authenticated local Wrangler executable. Do not copy credentials into shell commands, source files, CI variables, or tickets.

```powershell
wrangler.cmd pages deployment list --project-name damnproof
wrangler.cmd d1 migrations list damnproof --remote
wrangler.cmd queues list
wrangler.cmd versions list damnproof-api
wrangler.cmd versions list damnproof-evaluator
```

Preview and production Worker health checks:

```powershell
Invoke-WebRequest https://damnproof-api-preview.thecanvaplug.workers.dev/health
Invoke-WebRequest https://damnproof-api.thecanvaplug.workers.dev/health
Invoke-WebRequest https://damnproof-evaluator-preview.thecanvaplug.workers.dev/health
Invoke-WebRequest https://damnproof-evaluator.thecanvaplug.workers.dev/health
```

## Deploy procedure

1. Run `npm run check`, `npm run build`, and `git diff --check`.
2. Run `scripts/verify-production-config.ps1 -Environment preview` and confirm required secret names are present before a live preview acceptance test.
3. Review the exact Wrangler dry-run output for the Worker being changed:

   ```powershell
   npm --workspace @damnproof/cloud-api run build
   npm --workspace @damnproof/cloud-worker run build
   ```

4. Deploy preview first and verify `/health`, `/ready`, webhook configuration behavior, logs, and the relevant queue consumer.
5. Record the deployment ID and test result in the release note.
6. Production deployment requires explicit owner approval for the exact Worker or Pages target.

## D1 backups and migrations

Before a production schema change, export a dated backup and retain it outside the repository:

```powershell
wrangler.cmd d1 export damnproof --remote --output backups/damnproof-YYYYMMDD-HHmm.sql
wrangler.cmd d1 migrations apply damnproof --remote
```

Never commit customer data or database exports. Apply the same migration to preview first, then verify readiness and the affected queries before production.

## Queues and dead letters

The evaluator consumer retries bounded failures three times. Failed messages are routed to the configured dead-letter queue. Inspect queue configuration before changing retry behavior:

```powershell
wrangler.cmd queues list
```

Dead-letter messages require an explicit operational decision: fix the root cause, replay only the affected safe messages, or discard them after confirming no customer result is lost. Do not bulk-replay a DLQ without checking message schema, tenant scope, and idempotency.

## Rollback and incident response

If a deployment causes incorrect checks, elevated errors, secret exposure, or runaway cost:

1. Stop further production deploys and disable the affected integration if necessary.
2. Preserve request IDs, deployment IDs, queue names, and timestamps; do not copy secrets or raw repository content into the incident record.
3. Inspect Worker logs and the evaluator DLQ.
4. Roll back to the last known-good Worker version only after confirming the target version ID:

   ```powershell
   wrangler.cmd versions list damnproof-api
   wrangler.cmd versions list damnproof-evaluator
   wrangler.cmd rollback --name damnproof-api
   wrangler.cmd rollback --name damnproof-evaluator
   ```

5. Rotate any exposed GitHub, Stripe, model, or webhook credential at the provider, then update the Worker secret through the approved secret-management process.
6. Re-run the acceptance checks and document the customer-visible impact.

The hosted system is not ready for a private beta until the required secret names are present on the intended Worker targets, GitHub App OAuth/setup binding and tenant-authenticated result reads/deletes work, webhook and billing events have been tested, and the real flawed-PR acceptance test passes in a controlled repository. Model consent is optional for the deterministic path but required before enabling model calls.
