# What a skeptical reviewer can verify in 10 minutes

From a clean checkout:

```bash
npm ci
npm run check
npm run benchmark
npm run index:replay
```

For the complete receipt-success and deliberate-tamper-failure path, follow [assurance-quickstart.md](assurance-quickstart.md). Then inspect the machine-readable Index summary and verify one generated receipt:

```bash
npx damnproof verify benchmark/out/clean-research.receipt.json
npx damnproof verify benchmark/out/clean-research--model-a-pass.replay.receipt.json
```

A reviewer can verify that:

1. The Evidence output has a versioned schema and carries explicit limitations.
2. Task instructions are hashed in the manifest and receipt.
3. Artifact content is represented by SHA-256 hashes rather than copied into the receipt.
4. The receipt body is signed with Ed25519 and tampering causes verification failure.
5. The evidence, execution, and authorization checkers are separate plugins.
6. Missing deliverables and unauthorized tool events fail independently of model prose.
7. Synthetic benchmark receipts are generated offline and re-verified locally.
8. The Index summary names its methodology version, limitations reference, policy identity/hash, decision counts, expected modules, actual modules, and outcome match for all eleven fixtures, including reference, grounding, and inconclusive evidence cases.
9. The replay summary names each pre-recorded output cell and shows that all thirteen replay receipts verify and match recording-level expectations.

The reviewer should also read [LIMITATIONS.md](../LIMITATIONS.md) and treat every positive result as bounded evidence, not a certification claim.
