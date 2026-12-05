# Architecture boundaries

These are the current, testable boundaries for the Stockroom sales server:

1. `src/index.ts` owns MCP registration and request routing; it does not import the Postgres driver or open a transaction.
2. Database access stays in `src/*Store.ts` and `src/events.ts`, which set `app.tenant_id` within a transaction before touching tenant rows.
3. Widgets render data as React text and never use `dangerouslySetInnerHTML` or import a database driver.
4. Tool inputs never accept `orgId` or `userId`; identity is derived from the verified bearer token.
5. Authentication and confirmation signing keys are read only from Worker secrets and never logged or returned.

The script catches direct violations of these rules. It is not a substitute for review: it cannot prove that every SQL statement uses the tenant transaction, that authorization decisions are correct, or that untrusted data is safe in every context.
