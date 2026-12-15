# Stage A EGM review

Review date: 2026-12-15

Three independent Goldfish reviews were run against the current repository:

- `egm-zoom-out` — Skeptical Architect
- `egm-design` — Design Critic
- `egm-implementation-readiness` — Readiness Auditor

All three returned `BLOCKED`. The worktree was clean before remediation.

## Consolidated findings

| Severity | Finding | Evidence | Decision |
| --- | --- | --- | --- |
| Critical | Real GitHub App acceptance path is not configured or runnable | `apps/web/app/index.html`, `docs/security-review.md` | External blocker; do not invent credentials. Build a local harness and keep install control disabled until configured. |
| Critical | Official flawed report did not prove conflicting-number detection | `examples/reports/flawed-report.md`, `apps/cloud-worker/src/evaluate.ts`, `packages/core/src/engine.ts` | Fix with a deterministic evidence-number mismatch rule and fixture. |
| Critical | No executable end-to-end acceptance harness | Missing `tests/fixtures` and integration runner | Generate no-network fixtures and assertions before Stage B. |
| High | Queue limits were declared but not enforced | `packages/schemas/src/queue.ts`, `apps/cloud-worker/src/evaluate.ts` | Enforce URL, time, file, and model budgets; emit system errors. |
| High | D1 idempotency result was treated as inserted without affected-row semantics | `packages/database/src/index.ts` | Return true only for one inserted row and add replay tests. |
| High | Queue send failure could leave a claimed delivery with no recoverable enqueue | `apps/cloud-api/src/index.ts` | Add recoverable job enqueue state/reconciliation before claiming the hosted path complete. |
| High | Tenant-authenticated reads, deletion, and stored result lifecycle are missing | `migrations/0001_initial.sql`, `apps/cloud-worker/src/evaluate.ts` | Keep private-beta gate blocked; implement with a real auth identity, not a spoofable header. |
| High | SSRF handling did not reject credentials and all private-address forms | `packages/core/src/rules.ts`, `packages/core/src/fetcher.ts` | Harden literal checks and document the required production egress/DNS guard. |
| High | Check/comment list-then-create is not concurrency-safe | `packages/github/src/client.ts` | Add publication reconciliation/lease and concurrent retry tests. |
| High | GitHub Action invokes an unpublished `latest` package and cannot consume a directory | `action.yml`, `apps/cli/src/index.ts` | Make the action reproducible or explicitly block publishing until an artifact exists. |
| Medium | Model output can reach Markdown comments without evidence binding or escaping | `packages/core/src/engine.ts`, `packages/github/src/client.ts` | Treat model output as untrusted and sanitize/cap it. |
| Medium | Hosted policy is duplicated in worker instead of loaded from one source | `policies/research-report.yml`, `apps/cloud-worker/src/evaluate.ts` | Consolidate policy source after the vertical slice. |

## Stage A decision

`BLOCKED — remediate technical findings and re-run this review before proceeding to the next stage.`

The real GitHub App, billing, and authenticated session blockers require owner/provider configuration. They are explicitly tracked rather than papered over with invented values.

## Post-remediation re-review

The same three Goldfish roles re-reviewed the remediation slice. They confirmed that the deterministic conflicting-number rule, signed webhook-to-worker fixture, affected-row/job deduplication, bounded URL/time/model/file limits, signed-session result routes, redacted persistence, URL credential rejection, DNS-resolution guard, publication lease token, and bundled Action are now covered by code or local tests.

Stage A remains `BLOCKED` for the following reasons:

- The local vertical slice now covers signed webhook → durable job → queue message → worker → Check Run/comment, but a real Cloudflare queue/D1 concurrency test and controlled GitHub App run remain unavailable without registered credentials.
- The hosted identity/session issuer, account-to-installation setup binding, uninstall handling, and tenant-scoped result routes are now implemented. A controlled cross-tenant production integration test still requires configured credentials and a disposable repository.
- Cloudflare Workers cannot pin a later outbound fetch to the IP observed by the DNS guard; the guard fails closed on private answers, but production egress behavior still requires a reviewed platform/network decision.
- Wrangler name-only inspection confirms the GitHub/session/evaluator names are present, but the required Square names are absent in both API environments; Square live billing acceptance is therefore still blocked until the names in the hand-off package are present. Model credentials remain optional for the deterministic path.

Decision: `BLOCKED — do not advance to Stage B until the owner supplies the external identity/GitHub/Square decisions and the controlled acceptance test can run.`
