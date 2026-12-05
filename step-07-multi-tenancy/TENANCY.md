# Multi-Tenant Isolation Decision

Shared schema and row-level security is the default for small distributors. It keeps migrations and cost low while PostgreSQL policies enforce the tenant boundary. A dedicated Neon database is used for enterprise customers that require stronger compliance or isolation.

## Cross-Tenant Test Results

The test suite uses company A in the shared tier and company B in the enterprise tier. Guessed IDs, resource-like references, tenant-key collisions, role changes and removed membership must fail. All company-sensitive KV names use `tenantKey(ctx, ...)`.

## Invitation Limit

Invitations are accepted only for a signed-in user whose verified email matches the invitation. This implementation does not send email.
