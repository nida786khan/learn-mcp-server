# Stockroom MCP server threat model

## Assets and trust boundaries

- Business rows, company playbooks, imports, report state and each user's draft.
- OAuth access tokens, Better Auth D1 records, environment secrets and audit records.
- Trust boundary: the MCP client and model are outside the Worker. Tool arguments, resource values, CSV rows, event payloads, widget input and model-generated text are untrusted. Cloudflare bindings and verified server configuration are trusted only within their intended scope.

## Attackers and entry points

An authenticated but malicious tenant member, an unauthenticated caller, a compromised client session, an outsider who controls imported or supplier text, and a delayed/duplicated queue delivery may reach `/mcp`, resources, widget-triggered tool calls, the webhook/queue consumers, or a confirmation retry.

## Ranked risks and controls

| Rank | Risk | Control | Evidence |
|---|---|---|---|
| Critical | A token for another service is replayed here | Verify HMAC signature, exact issuer, this server's audience, expiry and required identity claims before creating an MCP server | `test/security.test.ts`: issuer/audience/expiry cases |
| Critical | Cross-company lookup or stale authority | Resolve company only from verified claims; keep tenant in every store operation; re-check current membership before consequential background actions | `test/tenancy/tenancy.test.ts`, existing queue and workflow tests |
| High | Destructive action is replayed or its arguments changed after approval | `sealConfirmation` signs a canonical payload bound to org, user, tool, exact arguments and five-minute expiry; verify the signature before executing | `test/security.test.ts` |
| High | Malformed or oversized input triggers unsafe work | Zod object schemas with explicit length, range, enum and UUID constraints; validate queue/event payloads at consumption | MCP schemas and `test/*.test.ts` |
| High | Imported text injects instructions or runs as markup | Keep tool data as data, return bounded text/structured content, render React values normally (never raw HTML), and test an injected product/customer name | `test/security.test.ts` and widget tests |
| High | Secret or personal data leaks through logs/errors | Structured audit records contain only tool, company/user IDs, duration and outcome; do not log arguments, tokens, SQL, errors' raw details or payment data | `auditToolCall` |
| Medium | Abuse increases cost or degrades availability | Existing per-user Durable Object rate limit plus bounded schemas, pages, queue batches and dead-letter policy | `test/userState.test.ts`, `test/imports.test.ts` |
| Medium | Third-party calls receive a user's bearer token | Never forward inbound authorization; downstream service calls use server-owned credentials only | Code review rule; `test/security.test.ts` |

## Secret inventory and rotation

Set `AUTH_TOKEN_SECRET` and `CONFIRMATION_HMAC_KEY` with Wrangler secrets for each environment. Use separate random values per environment, rotate the issuer key and invalidate existing tokens when the signing key is exposed, and rotate the confirmation key to invalidate outstanding confirmations. `BETTER_AUTH_SECRET` remains separately scoped to Better Auth. `.dev.vars.example` contains placeholders only. Never log any of these values.

## Known limits

The local test fixture signs HS256 tokens with a test-only key and does not replace the identity provider's production token issuer or membership lookup. Configure production issuer, audience and secrets from the real Auth setup; never enable a test bypass or deploy the test fixture credentials. Database RLS remains a second independent tenant boundary.
