# Security policy

DamnProof processes repository content and attacker-controlled URLs. Report a security issue privately to the project owner before public disclosure. Do not include live credentials in an issue.

Current security commitments:

- Secrets are detected and never printed in findings.
- Localhost, loopback, link-local, and private-network URL targets are blocked.
- Evidence fetching has time and response-size limits.
- Tests use local fixtures and injected fetchers.
- The model-assisted evaluator will treat fetched pages as untrusted data.

The product flags evidence gaps and is not a guarantee of factual truth.
