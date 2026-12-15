# Stripe hand-off

## Products and prices

Create recurring monthly prices for the paid plans in the Stripe production account. Record the resulting IDs as `STRIPE_PRICE_PERSONAL`, `STRIPE_PRICE_TEAMS`, and `STRIPE_PRICE_AGENCY`. Do not put amounts or currency assumptions in code until the owner has selected them in Stripe.

For each price, verify:

- recurring billing is enabled;
- the product description matches the public pricing page;
- tax, invoice, cancellation, and customer-portal policy are selected deliberately;
- test-mode and live-mode price IDs are not mixed.

## Webhook

Create a live-mode endpoint at:

`https://damnproof-api.thecanvaplug.workers.dev/webhooks/stripe`

Subscribe only to the events currently handled by the API:

- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_failed`

Put the endpoint signing secret in `STRIPE_WEBHOOK_SECRET`. The API verifies the raw body, timestamp tolerance, signature, and event id before applying an update. A Stripe customer must carry the `tenant_id` metadata created by the checkout route.

## Controlled billing test

1. Sign in as a test tenant and start checkout for one test-mode price.
2. Complete payment with a Stripe test card in test mode.
3. Confirm the webhook reaches the matching environment and updates only that tenant’s subscription row.
4. Confirm a replay is reported as a duplicate and does not create a second subscription record.
5. Trigger a payment failure and verify the account becomes `past_due`.
6. Cancel the test subscription and verify the account becomes `canceled`/free according to the owner’s billing policy.

No paid plan should be advertised as live until these events and plan limits have been verified in the same environment.
