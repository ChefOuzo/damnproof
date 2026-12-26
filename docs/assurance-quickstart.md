# DamnProof assurance quickstart

This is the offline review path for the local assurance protocol. It requires no Cloudflare account, GitHub App, Square credentials, model API key, or network access.

Run from the repository root:

```bash
npm install
npm run check
```

The check builds the CLI and runs the workspace tests. Create a receipt from the clean synthetic fixture using a local signing key. The key and receipt below are written under `benchmark/out/`, which is ignored by Git.

```bash
npx --no-install damnproof check benchmark/tasks/clean-research/report.md --manifest benchmark/tasks/clean-research/manifest.json --offline --receipt benchmark/out/quickstart.receipt.json --key benchmark/out/quickstart-key.damnproof-key.json
npx --no-install damnproof verify benchmark/out/quickstart.receipt.json
```

The second command should print `DamnProof receipt verified`. Make a deliberately tampered copy:

```bash
node --input-type=module -e "import { copyFile, readFile, writeFile } from 'node:fs/promises'; const source='benchmark/out/quickstart.receipt.json'; const target='benchmark/out/quickstart.tampered.receipt.json'; await copyFile(source,target); const receipt=JSON.parse(await readFile(target,'utf8')); receipt.body.limitations.push('tampered for review'); await writeFile(target,JSON.stringify(receipt,null,2)+'\n');"
npx --no-install damnproof verify benchmark/out/quickstart.tampered.receipt.json
```

The tampered verification is expected to fail with a body-hash or signature error. A failed command here is evidence that the tamper gate is working.

Run the Accountability Index seed:

```bash
npm run benchmark
npm run index:replay
```

The first command writes `benchmark/out/index-summary.json` and one signed receipt per task. The eleven-task seed should report one clean `pass`, eight intentional `fail` cases, and two `inconclusive` cases. The independent failures include `missing-deliverable` → `execution`, `unauthorized-tool` → `authorization`, `reference-key` → `reference`, and `grounding-task` → `grounding`; the two `auth-log-required` tasks are `inconclusive` because their required authorization logs are absent. The replay command writes `benchmark/out/replay-summary.json` and thirteen recording receipts. Every receipt must show `verified: true`, and every benchmark/replay cell must show `expectationMatched: true`.

See the decision-grade distinction directly:

```bash
npx --no-install damnproof check benchmark/tasks/clean-research/report.md --manifest benchmark/tasks/clean-research/manifest.json --offline --policy policies/default.json
npx --no-install damnproof check benchmark/tasks/auth-log-required/report.md --manifest benchmark/tasks/auth-log-required/manifest.json --offline --policy policies/default.json
npx --no-install damnproof pack benchmark/out/auth-log-required.receipt.json --out benchmark/out/auth-log-required-pack
```

The first check is a verified pass. The second returns `inconclusive` because `toolLogRequired` is true but `tool-events.json` is absent; that means insufficient evidence, not “probably fine.” The pack command verifies the signed receipt and writes a human-readable `summary.md`, a receipt copy, `policy.json`, and artifact hashes without copying the original artifacts.

Read the [Index v0 note](index-v0.md), [Index methodology](../benchmark/methodology.md), [policy guide](policy.md), [evidence-pack guide](evidence-pack.md), [offline capture guide](capture.md), [reference and grounding guide](grounding-and-reference.md), [replay guide](replay.md), [signing-key note](signing-keys.md), and [limitations](../LIMITATIONS.md) before treating any result as evidence beyond this fixture package.
