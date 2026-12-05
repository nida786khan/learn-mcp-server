import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { testBearer } from "./auth";

async function call(id: number, method: string, token: "org-a" | "org-b", params: Record<string, unknown>, name?: string) {
  const bearer = await testBearer(token);
  const headers: Record<string, string> = { Host: "localhost", "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method, Authorization: `Bearer ${token}` };
  headers.Authorization = `Bearer ${bearer}`;
  if (name) headers["Mcp-Name"] = name;
  const response = await exports.default.fetch("http://localhost/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }) });
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return line ? JSON.parse(line.slice(6)) as any : text ? JSON.parse(text) as any : {};
}

describe("step-13 MCP Apps widgets", () => {
  it("links live sales tools to their MCP Apps resources", async () => {
    const result = await call(1, "tools/list", "org-a", {});
    const tools = (result.result?.tools ?? []) as Array<{ name: string; _meta?: { ui?: { resourceUri?: string } } }>;
    expect(tools.find((tool) => tool.name === "show_orders")?._meta?.ui?.resourceUri).toBe("ui://stockroom/orders-table.html");
    expect(tools.find((tool) => tool.name === "show_sales_chart")?._meta?.ui?.resourceUri).toBe("ui://stockroom/sales-chart.html");
  });
  it("reads the three ui:// resources", async () => {
    for (const uri of ["ui://stockroom/orders-table.html", "ui://stockroom/sales-chart.html", "ui://stockroom/order-form.html"]) {
      const result = await call(2, "resources/read", "org-a", { uri }, uri);
      expect(result.result?.contents?.[0]?.mimeType).toBe("text/html;profile=mcp-app");
    }
  });
});
