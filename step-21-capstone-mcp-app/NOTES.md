# Stockroom Inventory design notes

## Selected extras

- **Durable draft state (Step 11):** staff may refine a reorder over several conversations; a server-side draft avoids losing line items. A stateless form would require users to repeat work. The extra uses a Worker Durable Object and adds storage and operational setup; test its per-company/per-user identity before release.
- **Background imports (Step 12):** client onboarding may include a large product catalogue. A queue keeps the MCP request responsive and supports retries; a synchronous tool is unsuitable for large imports. It adds queue, dead-letter and consumer monitoring costs.

## Extras not selected

- Company SSO: not requested for the initial small-business release; email sign-in is simpler.
- Dedicated Neon database: shared tables with forced RLS are adequate for the initial tier; a dedicated database adds migration and compute costs.
- Semantic search: SKU/name filters meet the current catalogue task; embeddings add AI and storage cost without a demonstrated need.
- Workflows and Tasks: imports do not need multi-stage waits or user-visible long-running workflows yet.
- Events: the client has no downstream subscriber that requires a published event stream.
- Self-serve billing and directory listing: begin with a manually managed pilot and validate demand first.

## Scope decisions

This implementation focuses on the core inventory model and intent-selected widgets. Company admin authority is represented by the verified `admin` role; the production identity provider and its membership synchronization require account-specific setup.
