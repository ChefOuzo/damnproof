# GitHub App hand-off

This is the exact setup required before the hosted GitHub path can accept customer traffic. Create one App for DamnProof and use separate preview and production webhook secrets if both environments are used.

## App registration

Use these settings:

- App name: `DamnProof` (or an available equivalent).
- Homepage URL: `https://damnproof.pages.dev`.
- Setup URL: `https://damnproof-api.thecanvaplug.workers.dev/auth/github/setup`.
- Callback URL for sign-in: the value of `GITHUB_OAUTH_REDIRECT_URI`, normally `https://damnproof-api.thecanvaplug.workers.dev/auth/github/callback`.
- Webhook URL: `https://damnproof-api.thecanvaplug.workers.dev/webhooks/github`.
- Webhook secret: generate a new high-entropy value and store it only as `GITHUB_WEBHOOK_SECRET`.
- Subscribe to `Pull request` and `Installation` events. The evaluator needs `opened`, `reopened`, and `synchronize` pull-request actions; the installation event creates the pending binding and handles uninstall.

## Minimum permissions

Set repository permissions to:

| Permission | Access | Why |
| --- | --- | --- |
| Contents | Read-only | Read changed Markdown at the pull-request head. |
| Pull requests | Read-only | Read pull-request files and metadata. |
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

Run from the repository root with the already authenticated local Wrangler CLI. Paste values interactively when Wrangler prompts; never put values in this repository, shell history, chat, or issue comments. Cloudflare documents that `wrangler secret put` creates/deploys a Worker version and that secret values are hidden from Wrangler/dashboard listings in [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

Production API:

```powershell
wrangler.cmd secret put GITHUB_WEBHOOK_SECRET --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put AUTH_SESSION_SECRET --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put GITHUB_OAUTH_CLIENT_SECRET --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put STRIPE_SECRET_KEY --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put STRIPE_WEBHOOK_SECRET --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put STRIPE_PRICE_PERSONAL --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put STRIPE_PRICE_TEAMS --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret put STRIPE_PRICE_AGENCY --config apps/cloud-api/wrangler.jsonc
```

Production evaluator:

```powershell
wrangler.cmd secret put GITHUB_APP_ID --config apps/cloud-worker/wrangler.jsonc
wrangler.cmd secret put GITHUB_PRIVATE_KEY --config apps/cloud-worker/wrangler.jsonc
```

The same names can be set on preview with `--env preview`. `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_APP_INSTALL_URL`, and `APP_ORIGIN` are non-secret configuration and should be set as Worker variables in the matching environment. If the dashboard is not available, `wrangler secret put` is acceptable for these values too, but keep the same names.

Verify names only:

```powershell
wrangler.cmd secret list --config apps/cloud-api/wrangler.jsonc
wrangler.cmd secret list --config apps/cloud-worker/wrangler.jsonc
wrangler.cmd secret list --config apps/cloud-api/wrangler.jsonc --env preview
wrangler.cmd secret list --config apps/cloud-worker/wrangler.jsonc --env preview
```

An empty array is a failed configuration check. The verifier must never print secret values.
