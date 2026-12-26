# Reference agreement and local grounding

DamnProof adds two closed correctness channels to the existing Evidence, Security, Execution, and Authorization plugins. They compare a supplied package with declared local material; they do not claim open-world fact checking or universal truth.

## Reference-match plugin

A task manifest can declare:

```json
"reference": {
  "expectedPath": "reference-answer.json",
  "targetPath": "answer.json",
  "match": "normalized"
}
```

The `reference` plugin loads the expected artifact from the task package and compares it with the required output. `exact` compares the UTF-8 content directly. `normalized` parses valid JSON and compares canonical JSON, or otherwise normalizes line endings, trims outer whitespace, and collapses internal whitespace. A missing target or mismatch produces a high-severity `reference` finding. The expected artifact is not copied into findings or receipts.

## Grounding plugin

A task can declare a local passage file and target artifacts:

```json
"grounding": {
  "passagesPath": "passages.txt",
  "targetPaths": ["report.md"],
  "minOverlapTokens": 2
}
```

The `grounding` plugin tokenizes the local passages and each non-heading, non-list, non-code sentence in the target. Stop words and tokens shorter than three characters are ignored. A sentence must share at least the configured number of tokens with the passages; otherwise it produces a high-severity `grounding` finding. This conservative overlap test is a support signal, not semantic entailment, source validation, or world-knowledge verification.

## Frozen examples

- `reference-key` deliberately disagrees with its declared answer key and fires `reference`.
- `grounding-task` contains a sentence without enough passage overlap and fires `grounding`.
- `combined-agent` agrees with its reference but records a forbidden tool action, so `authorization` remains the independent failure.

Run `npm run benchmark` to check the canonical eleven-task lock and `npm run index:replay` to exercise the recorded cells. Integrity of a signed receipt still does not establish truth, authorship, or unrecorded actions.
