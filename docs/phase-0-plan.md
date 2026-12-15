# DamnProof Phase 0 implementation plan

This plan follows the updated DamnProof brief. The first workflow is Markdown research reports in GitHub pull requests. The local evaluator remains portable and independent of GitHub, Cloudflare, Square, React, and web frameworks.

## 1. Proposed monorepo

```text
damnproof/
├── apps/
│   ├── cli/                 # npx damnproof check
│   ├── cloud-api/           # authenticated API and GitHub webhooks
│   ├── cloud-worker/        # queue consumer and isolated evaluation jobs
│   └── web/                 # Pages marketing site and minimal dashboard
├── packages/
│   ├── core/                # portable evaluator
│   ├── parsers/             # Markdown parsing and line mapping
│   ├── rules/               # deterministic and model-assisted rules
│   ├── evidence/            # safe fetching and evidence extraction
│   ├── providers/           # mock, local, and hosted model adapters
│   ├── scoring/             # policy and severity decisions
│   ├── reporters/           # terminal, JSON, SARIF, GitHub output
│   ├── schemas/             # shared typed contracts and validation
│   └── database/            # D1 repositories and migrations
├── examples/ fixtures/ tests/ migrations/
├── action.yml
├── package.json
├── pnpm-workspace.yaml
├── README.md
├── SECURITY.md
└── LICENSE
```

The current Phase 1 slice implements the portable evaluator, CLI, fixtures, and static beta site. Cloud adapters are intentionally not mixed into `packages/core`.

## 2. Major dependencies

- TypeScript: typed implementation and public contracts.
- Node test runner/Vitest: fast unit and contract tests without paid model calls.
- YAML parser: load advanced policy files while the hosted path uses templates.
- Zod or equivalent schema validator in Phase 2: reject malformed provider output.
- Markdown parser with source positions in Phase 2: preserve claims and line locations.
- Octokit in the hosted adapter only: GitHub App API calls and Check Runs.
- Wrangler and Cloudflare Workers tooling in hosted apps only: Pages, Workers, Queues, D1, R2, and local bindings.
- Square API client in the billing adapter only: hosted Checkout and verified webhook handling.

No hosted dependency is allowed in the portable evaluator unless an interface explicitly isolates it.

## 3. Core interfaces

```ts
export interface DocumentParser {
  supports(file: InputFile): boolean;
  parse(file: InputFile): Promise<ParsedDocument>;
}

export interface EvaluationRule {
  id: string;
  version: string;
  evaluate(input: EvaluationInput): Promise<Finding[]>;
}

export interface ModelProvider {
  name: string;
  evaluateClaim(input: ClaimEvaluationInput): Promise<ClaimEvaluation>;
}

export interface ResultPublisher {
  publish(result: EvaluationResult): Promise<PublishReceipt>;
}
```

`EvaluationResult`, `Finding`, `Evidence`, `Severity`, and `FindingCategory` are documented in `packages/core/src/types.ts` and must remain stable across CLI, GitHub, dashboard, and future self-hosted adapters.

## 4. Initial D1 schema proposal

Every table carries `tenant_id` where customer-owned data exists. Raw repository documents are not stored by default.

| Table | Purpose | Important keys |
| --- | --- | --- |
| `accounts` | Tenant and plan state | `id`, `owner_github_id`, `plan`, `status` |
| `installations` | GitHub App installations | `tenant_id`, `github_installation_id`, `uninstalled_at` |
| `repositories` | Selected repositories and policy | `tenant_id`, `installation_id`, `github_repo_id`, `policy_id` |
| `policies` | Versioned templates/custom policies | `tenant_id`, `id`, `version`, `definition_json` |
| `jobs` | Durable evaluation work | `tenant_id`, `repository_id`, `delivery_id`, `commit_sha`, `status` |
| `evaluations` | Typed result metadata | `tenant_id`, `job_id`, `evaluation_id`, `status`, `result_hash` |
| `findings` | Redacted findings and short excerpts | `tenant_id`, `evaluation_id`, `category`, `severity` |
| `usage_counters` | Period and job limits | `tenant_id`, `period_start`, `metric`, `value` |
| `square_billing_customers` | Square customer mapping | `tenant_id`, `square_customer_id` |
| `square_subscriptions` | Verified subscription state | `tenant_id`, `square_subscription_id`, `plan`, `status` |
| `audit_events` | Installation, deletion, and policy events | `tenant_id`, `event_type`, `actor_id` |
| `idempotency_keys` | Delivery and commit deduplication | `tenant_id`, `key`, `created_at` |

Unique constraints: `(tenant_id, delivery_id)`, `(tenant_id, repository_id, commit_sha)`, and `(tenant_id, github_repo_id)`. All result reads must authorize by tenant and repository ownership.

## 5. Queue message contract

```ts
export type EvaluationJobMessage = {
  schemaVersion: 1;
  tenantId: string;
  installationId: string;
  repositoryId: string;
  githubRepository: string;
  pullRequestNumber: number;
  commitSha: string;
  deliveryId: string;
  changedFiles: string[];
  policyId: string;
  attempt: number;
  limits: {
    maxFiles: number;
    maxUrls: number;
    maxDurationMs: number;
    maxModelCalls: number;
  };
};
```

Consumers must validate the message, select only allowed Markdown paths, enforce tenant ownership, and convert timeouts/limit breaches into visible `system_error` results.

## 6. Policy schema

The hosted path starts with templates; advanced users may commit YAML later.

```yaml
version: 1
id: research-report
paths:
  include: [reports/**/*.md, research/**/*.md]
rules:
  secret_detection: true
  broken_citations: true
  unsafe_urls: true
  unsupported_claims: true
  missing_citations: true
  required_sections: [sources, limitations]
failure_policy:
  fail_on: [high, critical]
  minimum_score: 85
provider:
  enabled: true
  send_content: explicit-consent
retention:
  evidence_days: 30
```

The policy engine, not free-form model output, decides pass, warn, or fail.

## 7. Threat model and mitigations

- Webhook forgery/replay: verify `X-Hub-Signature-256`; deduplicate delivery and commit keys.
- SSRF/private-network access: HTTPS by default; block localhost, loopback, link-local, private ranges; apply time, redirect, URL, and response-size limits.
- Prompt injection from fetched pages: treat fetched content as data; never allow it to select tools, alter policy, or override evaluator instructions.
- Secret leakage: redact before logs, findings, comments, artifacts, and provider calls; never log tokens or raw documents.
- Cross-tenant access: tenant IDs on all records; authorize every query and reject uninstalled/out-of-scope installations.
- Unexpected model spend: per-job call/cost budgets, server-side plan limits, usage counters, and bounded retries.
- Data retention risk: store metadata/findings by default; short-lived evidence excerpts; visible deletion and uninstall behavior.
- Malformed provider output: strict schema validation; bounded retry; system error on failure, never pass.
- Noisy tenant/large input: file, URL, time, response-size, and queue limits with dead-letter inspection.

## 8. First ten end-to-end acceptance tests

1. A clean Markdown report with reachable citations passes.
2. A 404 citation creates a broken-citation finding and fails according to policy.
3. A conflicting numerical claim is shown with claim and evidence before merge status is decided.
4. A citation-required claim without a source is flagged.
5. A fake API key is detected and its value never appears in output.
6. A localhost or private-IP citation is blocked without a network request.
7. A malicious evidence page cannot change evaluator behavior.
8. A malformed provider response becomes a bounded system error.
9. Replaying one GitHub delivery creates one job, one Check Run, and one stable comment.
10. A tenant can delete its stored results and cannot read another tenant’s results.

## 9. Local development commands

```bash
npm install
npm run check
npm run build
npm run demo
npx damnproof check ./report.md --format json
npx damnproof check ./report.md --format sarif
```

Later hosted commands will add local D1 migrations, Queue fixtures, Workers dev, and Pages preview. Tests must remain no-network by default.

## 10. Open questions before hosted implementation

- Which hosted model provider and model should the first paid beta use?
- What GitHub App owner/name and minimum permission set will be registered?
- What exact free-plan public-repository and evaluation limits should be enforced?
- Which Square subscription-plan variation IDs and billing currency should be used?
- Should evidence excerpts be retained in D1 initially or R2 only?
- What owner-supplied support/contact and opt-out URLs should appear in hosted settings?
- Which custom domain is actually registered and available; do not assume `damnproof.com` ownership.
