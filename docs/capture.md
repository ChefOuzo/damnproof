# Offline capture

The capture command packages one supplied output into the existing replay layout. It is an offline fixture path: it reads a file or stdin, writes the artifact, hashes it, and records metadata. The `provider` field is a label, not proof that DamnProof contacted that provider.

From the repository root:

```bash
npx --no-install damnproof capture clean-research local-run \
  --input ./report.md \
  --artifact-path report.md \
  --model-label local-fixture \
  --provider operator
```

Stdin works without a model or network key:

```bash
cat ./report.md | npx --no-install damnproof capture clean-research stdin-run \
  --input - --artifact-path report.md --dry-run
```

PowerShell equivalent:

```powershell
Get-Content .\report.md -Raw | npx --no-install damnproof capture clean-research stdin-run --input - --artifact-path report.md --dry-run
```

The command writes:

```text
benchmark/recordings/<task-id>/<recording-id>/
  meta.json
  artifacts/<artifact-path>
  tool-events.json       # only when --tool-events is supplied
```

`meta.json` uses `damnproof.recording-meta.v0`, includes a timestamp, model/provider labels, expected recording outcome, and SHA-256 hashes. By default, expected status and modules come from `benchmark/index.json`; explicit `--expected-status` and `--expected-modules` values are available for a deliberate recording-level expectation. `--dry-run` marks the output as an offline fixture in the capture summary; it still writes the recording so replay can consume it.

After adding a recording, run:

```bash
npm run index:replay
```

Replay remains offline and uses no API keys. Current capture does not call external model APIs; a live provider adapter would need an explicit, separately reviewed implementation and credentials. Never place credentials, customer data, or unredacted provider responses in a recording.
