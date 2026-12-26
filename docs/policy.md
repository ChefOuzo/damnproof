# Assurance policy gates

DamnProof turns checker results into one of three decision outcomes:

- `pass`: required checks completed without a policy-blocking finding.
- `fail`: at least one finding blocks under the selected policy.
- `inconclusive`: the package lacks independent evidence needed to justify either a pass or a clean failure decision.

`inconclusive` is not “probably fine.” It means the reviewer needs more evidence.

## Policy file

Policies are JSON files using [assurance-policy-v0.schema.json](../schemas/assurance-policy-v0.schema.json). YAML is intentionally not accepted in this offline slice so hashing is deterministic: DamnProof canonicalizes JSON by recursively sorting object keys and omitting undefined values, then SHA-256 hashes that canonical form.

The default policy is [policies/default.json](../policies/default.json). It enables the six assurance modules, blocks critical/high findings, warns on medium/low findings, and treats missing required evidence as `inconclusive`.

The policy fields are:

- `enabledModules`: modules that run for this evaluation.
- `severityEffects`: `block`, `warn`, or `ignore` for each severity.
- `requireToolLog`: whether a task that declares `toolLogRequired` must supply `tool-events.json`.
- `missingToolLog`: whether a missing required log becomes `fail` or `inconclusive`.
- `insufficientEvidence`: whether explicit insufficient evidence blocks or produces `inconclusive`.
- `humanException`: disabled metadata stub; there is no exception workflow yet.

## CLI

```bash
npx --no-install damnproof check ./report.md --offline --policy policies/default.json
npm run benchmark -- --policy ../../policies/default.json
npm run index:replay -- --policy ../../policies/default.json
```

Receipts include the policy ID, version, canonical policy hash, and policy snapshot. Benchmark and replay summaries include the same policy identity/hash plus per-task or per-recording overall status and counts for blocking findings, warnings, and insufficient evidence.

Tasks opt into tool-log evidence with `"toolLogRequired": true`. With that declaration, `requireToolLog: true`, and no `tool-events.json`, the policy emits an `insufficient_evidence` finding and defaults to `inconclusive`. This avoids treating an absent log as an empty, successful log while preserving older fixtures that never declared authorization logging in scope.

To make high-severity findings warnings for a review-only run, change `severityEffects.high` to `warn`. To make a missing required tool log a hard failure, set `missingToolLog` to `fail` and `insufficientEvidence` to `block`.
