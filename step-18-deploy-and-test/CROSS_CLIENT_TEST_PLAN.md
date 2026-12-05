# Cross-client release test plan

Run this checklist against a staging URL after local tests pass. Do not use production customer data.

## Shared protocol checks

- [ ] `initialize` and `tools/list` work from a clean connector connection.
- [ ] Unauthorized requests are rejected; a token for the wrong audience is rejected.
- [ ] Each read tool returns useful text and structured content when no widget surface is available.
- [ ] Invalid inputs receive a clear error without revealing internal details.
- [ ] Tenant A cannot read or change tenant B's rows, settings, job state or cached values.

## claude.ai and Claude Desktop

- [ ] Add the staging MCP URL as a custom connector and reconnect after schema changes.
- [ ] Ask for recent orders, monthly sales, an order form and a policy lookup; record the selected tool and expected widget.
- [ ] Confirm the widget renders in the host theme and user-entered text stays text.
- [ ] Confirm a confirmation retry works only for the same tenant/user and expires.
- [ ] Capture sanitized screenshots as `claude.png`.

## ChatGPT (custom MCP server)

- [ ] Add the same staging MCP URL using ChatGPT's custom MCP server connection.
- [ ] Repeat the same prompts; record tool choice, structured result and widget outcome independently.
- [ ] Verify tools remain usable when the Apps extension is unavailable and results fall back to text.
- [ ] Confirm errors and tenant boundaries match Claude.
- [ ] Capture sanitized screenshots as `chatgpt.png`.

## Release evidence

Record pass/fail, date, client version and sanitized notes in `NOTES.md`. No live deployment or client test was performed by this repository change.
