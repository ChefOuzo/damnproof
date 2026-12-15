# GitHub App hand-off

This is the exact setup required before the hosted GitHub path can accept customer traffic. Create one App for DamnProof and use separate preview and production webhook secrets if both environments are used.

## Corrections to the walkthrough

The GitHub App ID and private key belong to the evaluator Worker, not the API Worker. The evaluator is the only service that mints installation access tokens. The API receives and authenticates webhooks, owns browser sessions, and calls Square.

The URLs below are the currently deployed Worker URLs; do not use the placeholder `damnproof-api.your-subdomain.workers.dev` values from the walkthrough:

| Setting | Production value |
| --- | --- |
| Homepage | `https://damnproof.pages.dev` |
| Sign-in callback | `https://damnproof-api.thecanvaplug.workers.dev/auth/github/callback` |
| App setup URL | `https://damnproof-api.thecanvaplug.workers.dev/auth/github/setup` |
| Webhook URL | `https://damnproof-api.thecanvaplug.workers.dev/webhooks/github` |
| App installation URL variable | `https://github.com/apps/<app-slug>/installations/new` |

`<app-slug>` is assigned by GitHub after App registration. Set the complete `/installations/new` URL as `GITHUB_APP_INSTALL_URL`; it is not safe to guess the slug or use the older `/install` path.

For preview, use a separate GitHub App with its own App ID, private key, OAuth client credentials, webhook secret, and installation URL. A GitHub App has one webhook target, so setting the production App’s webhook to preview would divert production deliveries. The preview URLs are `https://damnproof-api-preview.thecanvaplug.workers.dev/auth/github/callback`, `https://damnproof-api-preview.thecanvaplug.workers.dev/auth/github/setup`, and `https://damnproof-api-preview.thecanvaplug.workers.dev/webhooks/github`.

## App registration

Use these settings:

- App name: `DamnProof` (or an available equivalent).
- Homepage URL: `https://damnproof.pages.dev`.
- Setup URL: `https://damnproof-api.thecanvaplug.workers.dev/auth/github/setup`.
- Callback URL for sign-in: the value of `GITHUB_OAUTH_REDIRECT_URI`, normally `https://damnproof-api.thecanvaplug.workers.dev/auth/github/callback`.
- Webhook URL: `https://damnproof-api.thecanvaplug.workers.dev/webhooks/github`.
- Webhook secret: generate a new high-entropy value and store it only as `GITHUB_WEBHOOK_SECRET`.
- Subscribe to `Pull request` events. The evaluator needs `opened`, `reopened`, and `synchronize` pull-request actions. GitHub rejected `installation` as a selectable default event in the manifest for this App; the webhook parser still accepts installation lifecycle deliveries when GitHub emits them. `Installation repositories` is optional future repository-selection UX and is not required for authorization.

## Minimum permissions

Set repository permissions to:

| Permission | Access | Why |
| --- | --- | --- |
| Contents | Read-only | Read changed Markdown at the pull-request head. |
| Pull requests | Read and write | Read pull-request files and metadata; required for GitHub’s pull-request comment publication path. |
| Checks | Read and write | Create/update the single DamnProof Check Run. |
| Issues | Read and write | Create/update the stable pull-request comment through the Issues API. |
| Metadata | Read-only | Required by GitHub and automatically granted. |

Do not grant administration, deployments, actions, members, secrets, or write access to repository contents. The App should not be able to push code or change repository settings.

GitHub’s permission guidance and installation webhook behavior are documented in [Choosing permissions for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-github-app/choosing-permissions-for-a-github-app) and [Webhook events and payloads](https://docs.github.com/en/webhooks/webhook-events-and-payloads).

## Installation binding

The authenticated flow is intentionally two-step:

1. Sign in at `/auth/github/start`. The callback creates or reuses an account and sets the `damnproof_session` cookie.
2. Visit `/auth/github/install`. The signed state is carried through GitHub App installation to `/auth/github/setup`; the setup callback binds the installation to that account.

Pull-request deliveries for an installation without an active account binding return `403 INSTALLATION_NOT_BOUND` and do not enqueue work. An uninstall marks the installation inactive; it does not delete stored results automatically.

## Secret commands

### Automated bootstrap

From the repository root, run `powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-github-app.ps1`. It starts a localhost callback, opens a prefilled GitHub App manifest, and installs the returned App ID, private key, webhook secret, OAuth credentials, and non-secret API settings into the production and preview Workers. Complete the GitHub registration in the authenticated browser within one hour. The script never writes the returned private key or secret values to the repository or terminal output.

Run from the repository root with the already authenticated local Wrangler CLI. Paste values interactively when Wrangler prompts; never put values in this repository, shell history, chat, or issue comments. Cloudflare documents that `wrangler secret put` creates/deploys a Worker version and that secret values are hidden from Wrangler/dashboard listings in [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

Production API:

```powershell
wrangler.cmd secret put GITHUB_WEBHOOK_SECRET --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put AUTH_SESSION_SECRET --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put GITHUB_OAUTH_CLIENT_SECRET --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_ACCESS_TOKEN --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_WEBHOOK_SIGNATURE_KEY --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_LOCATION_ID --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_PLAN_PERSONAL --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_PLAN_TEAMS --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_PLAN_AGENCY --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_AMOUNT_PERSONAL_CENTS --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_AMOUNT_TEAMS_CENTS --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put SQUARE_AMOUNT_AGENCY_CENTS --config apps/cloud-api/wrangler.jsonc
```

Production evaluator:

```powershell
wrangler.cmd secret put GITHUB_APP_ID --config apps/cloud-worker/wrangler.jsonc
wrangler.cmd secret put GITHUB_PRIVATE_KEY --config apps/cloud-worker/wrangler.jsonc
```

Do not put `GITHUB_APP_ID` or `GITHUB_PRIVATE_KEY` on `damnproof-api`; those names are required by `damnproof-evaluator`.

The same secret names can be set on preview with `--env preview`, but use the preview App/Square Sandbox resources. `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_APP_INSTALL_URL`, and `APP_ORIGIN` are non-secret configuration and should be set as Worker variables in the matching environment. If the dashboard is not available, `wrangler secret put` is acceptable for these values too, but keep the same names. `GITHUB_OAUTH_CLIENT_ID` is the GitHub App client ID; `GITHUB_OAUTH_CLIENT_SECRET` is that App’s OAuth client secret.

Verify names only:

```powershell
wrangler.cmd secret list --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret list --config apps/cloud-worker/wrangler.jsonc
wrangler.cmd secret list --config apps/cloud-api/wrangler.jsonc --env preview
wrangler.cmd secret list --config apps/cloud-worker/wrangler.jsonc --env preview
```

An empty array is a failed configuration check. The verifier must never print secret values.
