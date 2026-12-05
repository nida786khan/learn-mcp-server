# Observability

The Worker emits one JSON audit record per MCP HTTP request. Records include the tool label, tenant/user identifiers, duration and outcome only; they deliberately exclude arguments, bearer tokens, raw errors and business values.

In the Cloudflare dashboard, enable Workers Logs and Traces for the Worker, then search logs by `event=mcp.tool` and compare duration/outcome during a release. Use the same time range in Traces to inspect the request path; use Metrics for request volume, errors and CPU. Keep access limited and retention short enough for the client policy.

No live Cloudflare account, tail session, production trace, or external credentials are configured in this repository. Before enabling production telemetry, review the client's privacy and retention requirements.
