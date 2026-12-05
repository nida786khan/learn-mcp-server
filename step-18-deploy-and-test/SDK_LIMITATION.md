# Step 18 SDK limitation

The pinned `@modelcontextprotocol/server` 2.4.0 package does not export MCP Events extension APIs. This step does not claim that protocol Events are enabled. It defines typed `order.created` and `sales.threshold_reached` event payloads, writes order events to a tenant-protected transactional outbox, and uses an ordinary `list_recent_events` tool plus Cloudflare Queues as a portable fallback.

The queue test doubles exercise duplicate delivery and current-membership checks. The production consumer records processing on the outbox row with the event ID as its idempotency key. A future Events extension adapter can publish the same validated envelopes without changing their tenant or deduplication semantics.
