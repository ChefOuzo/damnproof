# Production configuration hand-off

The current deployed Worker targets are:

- API production: `damnproof-api`
- API preview: `damnproof-api-preview`
- evaluator production: `damnproof-evaluator`
- evaluator preview: `damnproof-evaluator-preview`

The API and evaluator are separate trust boundaries. Put webhook/session/Stripe secrets on the API, and put only the GitHub App token-minting credentials on the evaluator. The walkthrough’s instruction to put App ID/private key on the API would leave the evaluator unable to process jobs and would widen the API’s secret surface unnecessarily.

## Required secret names

| Worker | Production and preview names | Purpose |
| --- | --- | --- |
| API | `GITHUB_WEBHOOK_SECRET` | Verify raw GitHub webhook bodies. |
| API | `AUTH_SESSION_SECRET` | Sign and verify browser sessions and setup state. |
| API | `GITHUB_OAUTH_CLIENT_SECRET` | Exchange the GitHub sign-in code. |
| API | `STRIPE_SECRET_KEY` | Create server-side Checkout Sessions. |
| API | `STRIPE_WEBHOOK_SECRET` | Verify raw Stripe webhook bodies. |
| API | `STRIPE_PRICE_PERSONAL`, `STRIPE_PRICE_TEAMS`, `STRIPE_PRICE_AGENCY` | Select owner-created Stripe recurring prices. |
| evaluator | `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY` | Mint short-lived installation tokens. |

## Required non-secret variables

Set these separately in each Worker environment:

- API: `ENVIRONMENT`, `APP_ORIGIN`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_APP_INSTALL_URL`.
- evaluator: `ENVIRONMENT`.

Recommended production values are `APP_ORIGIN=https://damnproof.pages.dev`, `GITHUB_OAUTH_REDIRECT_URI=https://damnproof-api.thecanvaplug.workers.dev/auth/github/callback`, and `GITHUB_APP_INSTALL_URL=https://github.com/apps/<app-slug>/installations/new`. Preview must use the preview callback and a separate preview App installation URL.

The production values must use the production API URLs. Preview values must use the preview API URLs and preview Stripe/GitHub configuration where separate resources are used.

## Safe behavior when absent

- Missing webhook secrets return `503 CONFIGURATION_REQUIRED` before parsing or applying a request.
- Missing `AUTH_SESSION_SECRET` returns `503 CONFIGURATION_REQUIRED`; unsigned result access is never accepted.
- Missing Stripe keys/prices returns `503` or `400` and never creates an external session.
- Missing GitHub App credentials causes queue processing to fail and retry; it cannot publish a clean result.
- Unbound installations return `403 INSTALLATION_NOT_BOUND` and do not enqueue pull-request work.

Run `scripts/verify-production-config.ps1` before any live acceptance attempt. It checks names only and never reads or prints secret values.
