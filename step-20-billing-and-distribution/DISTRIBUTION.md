# Billing and distribution

## Plan and limits

Stockroom's example plan is **$49 per company per month**, with a 14-day trial. The plan includes up to 5 staff accounts, 2,000 monthly tool calls, and 1 GB of business data. A billing administrator can see usage and plan status; staff cannot change billing.

## Cost assumptions

The price is a teaching example, not a quotation. Estimate Cloudflare Worker, D1, and Neon usage from the customer's measured traffic and region before offering a real contract. Keep a margin for support, taxes, payment fees, and variable database consumption. Never use a production Stripe key in this bootcamp.

## Stripe setup checklist

1. Create a Stripe account dedicated to testing and keep it in test mode.
2. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` as local/deployed secrets; do not put values in source or commit `.dev.vars`.
3. Configure a webhook endpoint at `/webhooks/stripe` for subscription lifecycle events and copy the signing secret into the secret store.
4. Apply the `migrations/0001_billing.sql` D1 migration to the billing database.
5. Replay a test event, then verify duplicate delivery and out-of-order updates are safe before enabling a paid plan.

This repository does not create Stripe products, webhook endpoints, Cloudflare resources, or customer accounts. Complete those steps manually in the learner's own test accounts.
