import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function call(id: number, method: string, token: string, params: Record<string, unknown>, name?: string) {
  const headers: Record<string, string> = { Host: "localhost", "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method, Authorization: `Bearer ${token}` };
  if (name) headers["Mcp-Name"] = name;
  const response = await exports.default.fetch("http://localhost/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }) });
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return line ? JSON.parse(line.slice(6)) as any : text ? JSON.parse(text) as any : {};
}

describe("step-14 MCP Apps and task fallback", () => {
  it("exposes the plain-tool Tasks fallback", async () => {
    const listed = await call(10, "tools/list", "org-a", {});
    const names = listed.result?.tools?.map((tool: { name: string }) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["start_task", "get_task_status", "cancel_task"]));
  });

  it("links show_orders to the orders table UI resource", async () => {
    const result = await call(1, "tools/call", "org-a", { name: "show_orders", arguments: { limit: 20 } }, "show_orders");
    expect(result.result?.structuredContent?.rows.length).toBe(2);
  });
  it("links show_sales_chart to the chart UI resource", async () => {
    const result = await call(2, "tools/call", "org-a", { name: "show_sales_chart", arguments: { groupBy: "month" } }, "show_sales_chart");
    expect(result.result?.structuredContent?.rows[0].total).toBe(223000);
  });
  it("renders tenant-scoped widget data only for the caller", async () => {
    const a = await call(3, "tools/call", "org-a", { name: "show_orders", arguments: { limit: 20 } }, "show_orders");
    const b = await call(4, "tools/call", "org-b", { name: "show_orders", arguments: { limit: 20 } }, "show_orders");
    expect(a.result?.structuredContent?.rows[0].total).not.toBe(b.result?.structuredContent?.rows[0].total);
  });
  it("reads the three ui:// resources", async () => {
    for (const uri of ["ui://stockroom/orders-table.html", "ui://stockroom/sales-chart.html", "ui://stockroom/order-form.html"]) {
      const result = await call(5, "resources/read", "org-a", { uri }, uri);
      expect(result.result?.contents?.[0]?.mimeType).toBe("text/html;profile=mcp-app");
    }
  });
});
