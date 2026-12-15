# Real flawed-PR acceptance test

This procedure is the human-controlled gate. It must be run against a disposable GitHub repository and the configured live App. Do not use a customer repository or a real credential in the report.

## Preparation

1. Run `scripts/verify-production-config.ps1` for the intended environment and confirm every required name is present.
2. Confirm the GitHub App has the permissions in `docs/handoff/github-app.md`, is subscribed to pull-request and installation events, and is installed only on the disposable test repository.
3. Confirm the App setup callback binds the installation to the authenticated test tenant.
4. Copy `tests/fixtures/github/flawed-report.md` into the test repository under `reports/flawed-report.md` on a new branch. This is the official intentionally flawed fixture.
5. Open a pull request against the default branch.

## Expected first delivery

Within the normal queue latency, confirm:

- exactly one `DamnProof` Check Run exists for the head SHA;
- exactly one DamnProof pull-request comment exists, identified by `damnproof:evaluation:<repository>:<number>`;
- the Check Run/comment identify all five required categories: conflicting numerical claim, 404 citation, missing citation, redacted secret, and blocked localhost URL;
- the secret value `ghp_123456789012345678901234567890` does not appear in the Check Run, comment, Worker logs, D1 findings, or API result response;
- the localhost URL was reported as unsafe and was never fetched;
- the public annual-report URL may be fetched only if the selected egress decision permits it.

## Replay and update

6. Redeliver the same GitHub delivery, or replay the captured signed request without changing its delivery ID. Confirm no second job, Check Run, or comment is created.
7. Push a second commit to the same pull request. Confirm the existing Check Run and stable comment update for the new head; do not count the old head’s Check Run as a duplicate.
8. Inspect the evaluator DLQ and queue metrics after the run. There should be no unexpected message.

## Tenant deletion

9. Use the authenticated dashboard/API session for the test tenant to list results.
10. Delete one result and confirm it disappears for that tenant.
11. Attempt the same result URL with a different tenant session and confirm it returns no data/unauthorized behavior. Confirm the second tenant’s results are unchanged.

Record timestamps, deployment IDs, request IDs, Check Run URL, comment URL, and pass/fail evidence without recording secrets or raw report contents.
