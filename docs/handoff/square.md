# Square hand-off

## Plans and subscription variations

Create one Square subscription plan with three monthly subscription-plan variations:

| Plan | Suggested amount | Square value to store |
| --- | ---: | --- |
| Personal | $29/month | `SQUARE_PLAN_PERSONAL` and `SQUARE_AMOUNT_PERSONAL_CENTS=2900` |
| Teams | $99/month | `SQUARE_PLAN_TEAMS` and `SQUARE_AMOUNT_TEAMS_CENTS=9900` |
| Agency | $249/month | `SQUARE_PLAN_AGENCY` and `SQUARE_AMOUNT_AGENCY_CENTS=24900` |

Square’s Checkout API creates a hosted payment link for the selected subscription-plan variation. The amount sent by DamnProof must match the variation amount. Do not mix Sandbox variation IDs with production credentials.

## Application credentials

Create or use a Square Developer application and store its production access token as `SQUARE_ACCESS_TOKEN`. Store the application’s webhook signature key as `SQUARE_WEBHOOK_SIGNATURE_KEY`. Store the merchant location ID as `SQUARE_LOCATION_ID`.

Preview should use the Square Sandbox endpoint and Sandbox credentials:

`SQUARE_API_BASE_URL=https://connect.squareupsandbox.com/v2`

Production uses:

`SQUARE_API_BASE_URL=https://connect.squareup.com/v2`

## Webhook

Create a Square webhook subscription for:

`https://damnproof-api.thecanvaplug.workers.dev/webhooks/square`

Subscribe to:

- `subscription.created`
- `subscription.updated`
- `order.updated`
- `invoice.scheduled_charge_failed`

Square signs the exact notification URL plus the raw request body with HMAC-SHA256. DamnProof verifies `x-square-hmacsha256-signature` before parsing and uses the Square event ID for idempotency.

## Controlled billing test

1. Use Sandbox credentials and Sandbox subscription variations for preview.
2. Sign in as a test tenant and start checkout for one Sandbox plan.
3. Complete the Square Sandbox checkout.
4. Confirm the order metadata maps the Square customer and subscription to only that tenant.
5. Replay the same webhook and confirm it is reported as a duplicate.
6. Update or cancel the subscription and confirm the account plan/status changes.
7. Trigger a scheduled charge failure and verify the account becomes `past_due`.

No paid plan should be advertised as live until these events and plan limits have been verified in the matching Square environment.
