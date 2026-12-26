# DamnProof status

## Assurance track: decision-grade policy gates + evidence packs complete locally

The local-first assurance slice is implemented and tested. The existing Markdown Evidence evaluator remains Module 1; the repository now also has explicit manifest, integrity, security, execution, authorization, reference-match, grounding, policy gates, three-way outcomes, provenance, evidence-pack export, benchmark, offline capture, accountability-index metadata, recorded replay, and control-mapping contracts.

### Done

- Evidence Schema v0 is defined in `schemas/evidence-v0.schema.json` and is emitted by the CLI JSON path.
- Task Manifest v0 records instructions, an instruction SHA-256, required deliverables, allowed tools, forbidden actions, thresholds, limitations, and optional accountability metadata.
- Execution Receipt v0 combines the manifest, run metadata, artifact hashes, tool-event records, checker results, evidence output, and limitations.
- Local Ed25519 signing and verification are available through `check --receipt` and `verify`; receipt-body tampering fails verification.
- The plugin boundary includes Evidence, Security, Execution, Authorization, and a separately loadable stub checker. Findings are redacted before they enter receipts.
- Eleven non-sensitive offline fixtures cover a clean run, missing/empty deliverables, unauthorized tools, unsafe evidence, synthetic secret redaction, reference mismatch, local grounding failure, a combined boundary case, and two missing-authorization-log cases. `benchmark/index.json` freezes expected outcomes, modules, and `inconclusive` decisions; `npm run benchmark` writes and re-verifies every receipt plus `benchmark/out/index-summary.json`.
- The Index summary records methodology version, limitations reference, task IDs, schema versions, expected and actual outcomes, modules fired, receipt paths, verification, and expectation matching.
- Offline capture is implemented through `damnproof capture`; file/stdin fixture input writes replay-compatible `meta.json`, `artifacts/`, hashes, and optional `tool-events.json` without API keys.
- Reference-match and grounding plugins are independently loadable, unit-tested, and exercised by frozen tasks. Reference comparison is exact/normalized against a declared answer artifact; grounding is conservative local token overlap.
- Policy gates are declarative JSON with deterministic hashes, enabled modules, severity effects, missing-log handling, insufficient-evidence handling, and a disabled human-exception metadata stub. Every new receipt carries `pass`, `fail`, or `inconclusive`, decision counts, policy snapshot/hash, package/schema/plugin provenance, and best-effort Git commit metadata.
- Evidence packs are exported with `damnproof pack`; they verify the receipt before writing a redacted human summary, policy snapshot, receipt copy, and artifact hashes without original artifacts or keys.
- Recorded replay is implemented offline: thirteen hand-authored recording cells run against the eleven task manifests, carry recording metadata into receipts, verify recording artifact hashes, and write `benchmark/out/replay-summary.json`.
- `LIMITATIONS.md`, `docs/assurance-review.md`, and `docs/control-mapping.md` document the protocol’s boundaries and its non-certification control vocabulary.
- `docs/index-v0.md`, `docs/replay.md`, `docs/policy.md`, `docs/evidence-pack.md`, `docs/assurance-quickstart.md`, `docs/signing-keys.md`, and `benchmark/methodology.md` give a stranger a citable public note, policy contract, evidence-pack format, replay format, copy-pasteable local review path, and operator key-handling guidance.
- A tracked example manifest and signed receipt are available under `examples/assurance/`.
- Existing Pages parity work remains in the tree: the Pages source no longer hardcodes a Worker origin, and preview/production deployment scripts require an owner-approved HTTPS API origin.

### Verified locally

- `npm run check` passes across all workspaces.
- `npm run benchmark` passes its Index gate: 1 intentional `pass`, 8 intentional `fail` cases, 2 intentional `inconclusive` cases, every generated receipt verifies, and every expected module set matches.
- `npm run index:replay` passes its replay gate: 13/13 recording receipts verify and 13/13 recording expectations match.
- The quickstart tamper procedure produces an expected verification failure on the modified copy.
- `npx damnproof verify examples/assurance/signed-receipt.json` verifies.

### Not claimed / not ready

- A signed receipt proves integrity of the recorded package, not truth, legal compliance, certification, quality, or that unrecorded actions did not occur.
- Offline citation checks do not prove current source reachability, freshness, or unchanged source content.
- Accountability fields are caller-supplied declarations; local mode does not authenticate the named person.
- Pages has not been redeployed with the parity-safe build. The earlier preview deploy stopped before upload because Wrangler’s cached Pages account differs from the current OAuth account; no live Pages state changed.
- The preview GitHub App, disposable repository, webhook secret, installation, real PR acceptance evidence, and Square preview checkout remain unconfigured and are outside this assurance-track gate.
- There is no trusted policy registry, human exception workflow, key registry/CRL, statistical multi-run layer, or live capture adapter yet.

### Next highest-ROI action

Follow [docs/assurance-quickstart.md](docs/assurance-quickstart.md), try [docs/capture.md](docs/capture.md), inspect both summary artifacts, and optionally prepare a public commit/publish. The next technical gaps are a reviewed live-provider capture adapter, trusted key rotation, broader multi-run repeatability, and larger grounding/reference corpora; hosted deployment and billing remain separate and unproven.
