# Live Demo Mode and MCP connection

## Endpoints and production authentication

- The browser workspace is served at `/`.
- The production MCP endpoint is `/mcp` (Streamable HTTP).
- Production requests require `Authorization: Bearer <JWT>`. The Worker accepts HS256 JWTs signed with `AUTH_TOKEN_SECRET`, with `iss` matching `AUTH_ISSUER`, `aud` matching `MCP_AUDIENCE`, a valid expiry, and `sub`, `orgId`, and `role` claims. The role must be `member` or `admin`.
- The dashboard sends the bearer token in the `Authorization` header and keeps it only in page memory. It does not create tokens.

This repository currently has no production token-issuing endpoint or connected identity provider. `AUTH_ISSUER` and `MCP_AUDIENCE` in the checked-in Wrangler config are placeholders, and the test token helper is for tests only. Therefore production connection is not possible until a trusted token issuer is implemented and configured to issue tokens matching the verifier. Do not use test tokens or replace the issuer with a public demo bypass.

The configured MCP protocol version is `2026-07-28`. That revision removes the old `initialize` handshake and uses `server/discover`; the dashboard sends version and client metadata on each request. Do not send an `initialize` request to this server.

## Provision the isolated demo database

Live Demo Mode uses a separate database through a `DEMO_HYPERDRIVE` binding. The binding is intentionally not filled with a placeholder ID: create the resource in your own Cloudflare and Neon accounts, then add its real binding to `wrangler.jsonc`.

1. Create a Neon database dedicated to demo data. Do not use the production database or its connection string.
2. Create a Hyperdrive configuration pointing only to that demo database.
3. Add a `DEMO_HYPERDRIVE` entry to the existing `hyperdrive` array in `wrangler.jsonc`, using the actual ID returned by Cloudflare. For local development, include the demo database's local connection string in that binding entry. Keep all real credentials out of tracked files.
4. Apply this step's migrations to the demo database only. From this folder, temporarily set `DATABASE_URL` to the demo database connection string and run `npm run db:migrate`; then clear the temporary environment variable. This creates the tables and forced row-level security policies required by the demo.
5. Add a fresh random `DEMO_SESSION_SECRET` of at least 32 characters to the ignored local `.dev.vars`. For a deployed environment, set it with `npx wrangler secret put DEMO_SESSION_SECRET`. Keep it different from every other secret.
6. Run `npm run dev`, open the dashboard, and choose **Live Demo**. A successful session sets a short-lived, HTTP-only, same-site cookie; there is no pasted token. The Worker seeds sample rows in the dedicated database on first use.

The sample tenant is fixed to `stockroom-demo`, and every seeded record is visibly labeled `DEMO`. The reset tool deletes only rows with that tenant ID in the demo database and then restores the seed records. Do not point `DEMO_HYPERDRIVE` at production; the separate binding/database is the primary isolation boundary and the tenant filter/RLS are additional safeguards.

## Demo coverage and limitations

The demo exercises persisted sample orders, sales totals, customers, inventory, suppliers, and purchase-order drafts through MCP tools. `demo_create_order` accepts a sample customer ID and product IDs from the customer and inventory tools, calculates prices from saved product records, and reduces matching demo stock in the same transaction. Inventory edits and purchase-order drafts operate only on the dedicated demo database. Purchase-order drafts are not sent to suppliers.

Invoices and payments are not supported by the current Step 21 schema. An AI provider is also not configured. These modules are identified as unavailable in the dashboard rather than filled with fake records or AI answers. The production `/mcp` endpoint remains separately protected by its bearer-token verifier.
