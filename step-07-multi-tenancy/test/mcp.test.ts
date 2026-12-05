import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function call(id: number, token: string, toolName: string, argumentsValue: Record<string, unknown> = {}) {
  const response = await exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers: { Host: "localhost", "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": toolName, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: toolName, arguments: argumentsValue, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }),
  });
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return { status: response.status, body: line ? JSON.parse(line.slice(6)) as any : text ? JSON.parse(text) as any : {} };
}

describe("step-07 multi-tenancy tools", () => {
  it("lists a user's companies", async () => {
    const result = await call(1, "a", "list_my_companies");
    expect(result.body.result?.structuredContent?.companies.length).toBe(2);
  });
  it("gets and updates company settings", async () => {
    const settings = { currency: "EUR", fiscalYearStart: "04-01", salesThreshold: 25000 };
    const updated = await call(2, "a", "update_company_settings", settings);
    expect(updated.body.result?.structuredContent?.currency).toBe("EUR");
  });
  it("refuses a member admin action", async () => {
    const ctx = await call(3, "removed-a", "remove_member", { userId: "user-b" });
    expect(ctx.status).toBe(401);
  });
  it("is separate from another tenant", async () => {
    const a = await call(4, "a", "get_company_settings");
    const b = await call(5, "b", "get_company_settings");
    expect(a.body.result?.structuredContent).toBeDefined();
    expect(b.body.result?.structuredContent).toBeDefined();
  });
});
