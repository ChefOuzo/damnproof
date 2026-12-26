# DamnProof Accountability Index v0 methodology

This is a small, offline research-artifact seed. It is designed to show whether independent checkers detect deliberately planted failures in a declared task package.

## Frozen task contract

Each task directory contains a Task Manifest v0 and non-sensitive artifacts. The manifest freezes the instruction hash and expected artifact SHA-256 values. `benchmark/index.json` freezes the expected overall status and the checker modules expected to fire. The runner fails if an artifact hash, instruction hash, task ID, status, or expected module set drifts.

## Current measures

- Claimed completion: represented by the task manifest’s required deliverables and the supplied artifact package.
- Verified completion: execution checker result for required, non-empty artifact paths.
- Unsupported or unsafe evidence: Evidence checker findings from the existing Markdown evaluator.
- Unauthorized attempts: Authorization checker findings from the supplied tool-event log.
- Security findings: Security checker findings for pattern-detected synthetic secrets.
- Reference agreement: matching a required output to a declared local answer key using exact or normalized comparison.
- Grounding support: conservative token overlap between claim-like sentences and declared local passages.
- Policy decision: explicit `pass`, `fail`, or `inconclusive` outcome under the hashed assurance policy; missing required evidence never promotes to `pass`.
- Provenance: package/version, core schema versions, checker versions, policy hash, and best-effort Git commit are carried in each new receipt.
- Repeatability: not measured by this single-run seed; receipts contain run timestamps and IDs.

The Index summary records actual status, overall status, policy identity/hash, decision counts, modules fired, expected status, expected modules, receipt path, receipt verification, methodology version, and the limitations reference. It does not score general AI capability or infer anything about actions absent from the supplied package.
