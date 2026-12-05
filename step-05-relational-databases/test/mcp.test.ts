import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function call(id: number, method: string, token: string, params: Record<string, unknown> = {}, toolName?: string) {
  const headers: Record<string, string> = {
    Host: "localhost",
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": method,
    Authorization: `Bearer ${token}`,
  };
  if (toolName) headers["Mcp-Name"] = toolName;
  const response = await exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }),
  });
  const text = await response.text();
  const dataLine = text.split("\n").find((line) => line.startsWith("data: "));
  return { status: response.status, body: dataLine ? JSON.parse(dataLine.slice(6)) as any : text ? JSON.parse(text) as any : {} };
}

describe("step-05 Neon sales tools", () => {
  it("describes normalized sales tables", async () => {
    const result = await call(1, "tools/call", "org-a", { name: "describe_schema", arguments: {} }, "describe_schema");
    expect(result.body.result?.structuredContent?.tables.map((table: { name: string }) => table.name)).toEqual(["customers", "categories", "products", "orders", "order_items"]);
  });

  it("answers a fixed monthly revenue question", async () => {
    const result = await call(2, "tools/call", "org-a", { name: "answer_business_question", arguments: { question: "monthly_revenue" } }, "answer_business_question");
    expect(result.body.result?.structuredContent?.rows.length).toBe(2);
  });

  it("scopes mock sales data to the signed-in company", async () => {
    const a = await call(3, "tools/call", "org-a", { name: "answer_business_question", arguments: { question: "total_revenue" } }, "answer_business_question");
    const b = await call(4, "tools/call", "org-b", { name: "answer_business_question", arguments: { question: "total_revenue" } }, "answer_business_question");
    expect(a.body.result?.structuredContent?.rows[0].revenue).not.toBe(b.body.result?.structuredContent?.rows[0].revenue);
  });

  it("compares flat and normalized designs", async () => {
    const result = await call(5, "tools/call", "org-a", { name: "compare_designs", arguments: { question: "monthly_revenue" } }, "compare_designs");
    expect(result.body.result?.structuredContent?.anomalies.length).toBeGreaterThan(0);
  });
});
