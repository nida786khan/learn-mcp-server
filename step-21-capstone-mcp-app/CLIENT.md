# Stockroom Inventory client handover

## Product and price

Stockroom Inventory helps small distributors and retailers track stock, reorder points, suppliers and draft purchase orders in Claude or ChatGPT. Example plan: **$39 per company per month**, for up to 5 staff and 1,000 active SKUs. Confirm real hosting, support, tax and payment costs with the customer before quoting.

## Operations handover

- Every business query runs in a transaction and sets the tenant context before accessing inventory.
- Apply the committed Postgres migration to a new Neon project or branch before connecting Hyperdrive.
- Create the Auth D1 database and configure a real Better Auth issuer, audience and OAuth sign-in before accepting customers.
- Keep Stripe in test mode while validating subscription webhooks and deduplication.
- Review the step's threat model, architecture checks, client test checklist and NOTES before production.

## Manual account work

This repo does not create Cloudflare, Neon, OAuth or Stripe resources. Replace the zero IDs in Wrangler with resources owned by the learner; never use maintainer credentials or deploy from this workspace without explicit authorization.
