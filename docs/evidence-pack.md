# Evidence packs

An evidence pack is a reviewer-friendly export of one verified signed receipt. It is designed for a manager, customer reviewer, or assurance reader who does not need a Git checkout.

Create one after a benchmark or check run:

```bash
npx --no-install damnproof pack benchmark/out/auth-log-required.receipt.json \
  --out benchmark/out/auth-log-required-pack
```

The command verifies the receipt signature before writing:

```text
benchmark/out/auth-log-required-pack/
  summary.md
  receipt.json
  policy.json
  artifact-hashes.json
```

`summary.md` contains the task, overall status, policy identity/hash, decision counts, module breakdown, top blockers, and limitations. `receipt.json` is the signed receipt copy. `policy.json` is the policy snapshot when present. `artifact-hashes.json` lists paths, SHA-256 hashes, byte counts, and artifact kinds without copying the original artifacts.

Findings and summary text pass through DamnProof’s existing secret redaction. Packs do not include private signing keys or original artifact contents. A pack is still bounded evidence: its receipt proves that the recorded package was signed and not altered after signing; it does not prove universal truth, authorship, or that unrecorded actions did not occur.
