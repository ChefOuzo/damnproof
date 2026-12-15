# Security scanner configuration

The repository includes CI configuration for CodeQL, Trivy, OpenSSF Scorecard, Markdownlint, Vale, and a small Semgrep ruleset focused on this product’s trust boundaries. Local scanner binaries are optional developer tools; a missing local binary is reported as `NOT RUN`, never as a false pass.

Suggested local commands when the tools are installed:

```powershell
semgrep scan --config security/semgrep/damnproof.yml --error
trivy fs --severity HIGH,CRITICAL --ignore-unfixed .
```

The Semgrep rules are review prompts as well as findings. They do not replace the code-level invariants and tests in `packages/core`, `packages/github`, `apps/cloud-api`, and `apps/cloud-worker`.
