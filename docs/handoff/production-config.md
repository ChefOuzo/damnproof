# Production configuration hand-off

The current deployed Worker targets are:

- API production: `damnproof-api`
- API preview: `damnproof-api-preview`
- evaluator production: `damnproof-evaluator`
- evaluator preview: `damnproof-evaluator-preview`

The API and evaluator are separate trust boundaries. Put webhook/session/Square secrets on the API, and put only the GitHub App token-minting credentials on the evaluator. The App ID/private key belong only on the evaluator.

## Required secret names

| Worker | Production and preview names | Purpose |
| --- | --- | --- |
| API | `GITHUB_WEBHOOK_SECRET` | Verify raw GitHub webhook bodies. |
| API | `AUTH_SESSION_SECRET` | Sign and verify browser sessions and setup state. |
| API | `GITHUB_OAUTH_CLIENT_SECRET` | Exchange the GitHub sign-in code. |
| API | `SQUARE_ACCESS_TOKEN` | Create server-side Square subscription payment links. |
| API | `SQUARE_WEBHOOK_SIGNATURE_KEY` | Verify raw Square webhook bodies. |
| API | `SQUARE_LOCATION_ID` | Select the Square merchant location. |
| API | `SQUARE_PLAN_PERSONAL`, `SQUARE_PLAN_TEAMS`, `SQUARE_PLAN_AGENCY` | Select owner-created Square subscription-plan variations. |
| API | `SQUARE_AMOUNT_PERSONAL_CENTS`, `SQUARE_AMOUNT_TEAMS_CENTS`, `SQUARE_AMOUNT_AGENCY_CENTS` | Match the initial variation amounts sent to Square Checkout. |
| evaluator | `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY` | Mint short-lived installation tokens. |

## Required non-secret variables

Set these separately in each Worker environment:

- API: `ENVIRONMENT`, `APP_ORIGIN`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_APP_INSTALL_URL`, `SQUARE_WEBHOOK_URL`, `SQUARE_API_BASE_URL`.
- evaluator: `ENVIRONMENT`.

Recommended production values are `APP_ORIGIN=https://damnproof.pages.dev`, `GITHUB_OAUTH_REDIRECT_URI=https://damnproof-api.thecanvaplug.workers.dev/auth/github/callback`, `GITHUB_APP_INSTALL_URL=https://github.com/apps/<app-slug>/installations/new`, `SQUARE_WEBHOOK_URL=https://damnproof-api.thecanvaplug.workers.dev/webhooks/square`, and `SQUARE_API_BASE_URL=https://connect.squareup.com/v2`. Preview must use the preview callback, Sandbox Square endpoint, and separate preview App installation URL.

The production values must use the production API URLs. Preview values must use the preview API URLs and preview Square Sandbox/GitHub configuration where separate resources are used.

## Safe behavior when absent

- Missing webhook secrets return `503 CONFIGURATION_REQUIRED` before parsing or applying a request.
- Missing `AUTH_SESSION_SECRET` returns `503 CONFIGURATION_REQUIRED`; unsigned result access is never accepted.
- Missing Square credentials, location, plan variation IDs, or amounts returns `503` or `400` and never creates an external checkout link.
- Missing GitHub App credentials causes queue processing to fail and retry; it cannot publish a clean result.
- Unbound installations return `403 INSTALLATION_NOT_BOUND` and do not enqueue pull-request work.

Run `scripts/verify-production-config.ps1` before any live acceptance attempt. It checks names only and never reads or prints secret values.
