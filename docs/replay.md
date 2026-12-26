# Recorded replay

Recorded replay runs the same eleven task manifests against pre-recorded output packages. It is offline by default and does not call OpenAI, Anthropic, Cloudflare, GitHub, Square, or any other provider.

## Recording layout

```text
benchmark/recordings/<task-id>/<recording-id>/
  meta.json
  artifacts/
    report.md
  tool-events.json       # optional
```

`meta.json` follows [recording-meta-v0.schema.json](../schemas/recording-meta-v0.schema.json) and contains stable task/recording IDs, a synthetic or operator-supplied model label, optional provider/temperature/date/notes metadata, SHA-256 hashes for every artifact, and recording-level expected status/modules.

The replay runner rejects malformed metadata, unsafe IDs, missing hashes, artifact hash drift, duplicate recording IDs, and missing task recordings. It still runs the normal Evidence, Security, Execution, and Authorization plugins; it does not trust a model self-report.

## Run it

```bash
npm run index:replay
npx --no-install damnproof verify benchmark/out/clean-research--model-a-pass.replay.receipt.json
```

The command writes `benchmark/out/replay-summary.json` and one signed receipt per recording. Every summary cell includes task ID, recording ID, model label, expected and actual outcome, `overallStatus`, policy decision counts, modules fired, receipt path, verification, and `expectationMatched`. The summary also records the policy ID, version, and hash.

The current seed has thirteen recordings: two for `clean-research`, two for `missing-deliverable`, and one for each remaining task, including two intentionally incomplete authorization-log fixtures. The second clean recording intentionally contains an unsafe citation and therefore differs from the canonical task outcome; its recording-level expectation is `fail` with the Evidence module. The two `auth-log-required` cells are `inconclusive` because the required log is absent. This demonstrates why replay expectations belong to the recording cell as well as the canonical task lock.

## Adding a recording

1. Use the offline [capture command](capture.md), or create a new `<task-id>/<recording-id>` directory by hand.
2. Add Markdown artifacts under `artifacts/` using the manifest’s deliverable paths where applicable.
3. Add `tool-events.json` only for recorded tool activity; malformed entries fail closed.
4. Add `meta.json` with stable metadata, SHA-256 artifact hashes, and the expected result for this recording.
5. Run `npm run index:replay` and inspect `replay-summary.json`.

Do not place real credentials, private keys, customer data, or live provider responses in recordings. Use synthetic values and document the fixture’s limitation.

## Interpretation limits

Replay is not a live-model leaderboard, provider comparison, production acceptance test, or repeatability study. The recordings are hand-authored synthetic inputs. A verified replay receipt proves the integrity of the recorded replay package, not that a live model produced it or that omitted actions did not occur. See [LIMITATIONS.md](../LIMITATIONS.md).
