# Local signing-key handling

DamnProof’s local `--key` option stores a JSON Web Key file containing both private and public Ed25519 material. The private portion signs receipt bodies; `verify` needs only the public key embedded in the receipt.

## Generate and use a local key

```bash
npx --no-install damnproof check ./report.md --offline --receipt ./benchmark/out/report.receipt.json --key ./benchmark/out/operator.damnproof-key.json
npx --no-install damnproof verify ./benchmark/out/report.receipt.json
```

Keep the key file outside the repository when possible, or use an ignored path such as `benchmark/out/`. Never commit it, paste it into an issue, print it in logs, or attach it to a receipt. The tracked example receipt contains public verification material only.

On POSIX systems DamnProof requests restrictive file permissions when it creates a key. On Windows, use a directory with an ACL restricted to the operator because inherited permissions control the file. The repository ignores `.damnproof-key.json` and `*.damnproof-key.json` patterns as a second line of defense.

If `--key` is omitted, DamnProof creates an ephemeral in-memory key and adds a limitation stating that the receipt does not identify a long-lived operator. That mode is useful for demonstrations, not durable provenance.

Key rotation and a trusted key registry are future work. For now, rotate by generating a new key file, recording the new `keyId` in the operator’s private runbook, and retaining old public receipts for verification.
