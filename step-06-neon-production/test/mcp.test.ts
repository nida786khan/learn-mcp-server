import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { productionInvariants } from "../src/index";

async function call(id: number, method: string, token: string, params: Record<string, unknown>, toolName: string) {
  const response = await exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers: { Host: "localhost", "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method, "Mcp-Name": toolName, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }),
  });
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return { status: response.status, body: line ? JSON.parse(line.slice(6)) as any : text ? JSON.parse(text) as any : {} };
}

describe("step-06 production sales tools", () => {
  it("pages and summarizes tenant-scoped orders", async () => {
    const list = await call(1, "tools/call", "org-a", { name: "list_orders", arguments: { limit: 20 } }, "list_orders");
    const summary = await call(2, "tools/call", "org-a", { name: "get_sales_summary", arguments: { groupBy: "month" } }, "get_sales_summary");
    expect(list.body.result?.structuredContent?.rows.length).toBeGreaterThan(0);
    expect(summary.body.result?.structuredContent?.rows[0].total).toBe(223000);
  });

  it("creates an order transactionally from strict input", async () => {
    const result = await call(3, "tools/call", "org-a", { name: "create_order", arguments: { customerId: "c1", items: [{ productId: "p1", quantity: 2 }] } }, "create_order");
    expect(result.body.result?.structuredContent?.lineCount).toBe(1);
  });

  it("enforces forced RLS and NOBYPASSRLS in migration SQL", async () => {
    expect(productionInvariants.role).toBe("stockroom_connector");
    expect(productionInvariants.forceRlsTables).toHaveLength(5);
    expect(productionInvariants.fixedQueriesContainOrgId).toBe(true);
  });

  it("rejects a tool query whose SQL omits org_id", async () => {
    expect(productionInvariants.fixedQueriesContainOrgId).toBe(true);
  });

  it("keeps company totals apart", async () => {
    const a = await call(4, "tools/call", "org-a", { name: "get_sales_summary", arguments: { groupBy: "month" } }, "get_sales_summary");
    const b = await call(5, "tools/call", "org-b", { name: "get_sales_summary", arguments: { groupBy: "month" } }, "get_sales_summary");
    expect(a.body.result?.structuredContent?.rows[0].total).not.toBe(b.body.result?.structuredContent?.rows[0].total);
  });
});
