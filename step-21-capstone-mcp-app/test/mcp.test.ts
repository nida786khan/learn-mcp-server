import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { testBearer } from "./auth";

async function call(id: number, method: string, token: "org-a" | "org-b", params: Record<string, unknown>, name?: string) {
  const bearer = await testBearer(token);
  const headers: Record<string, string> = { Host: "localhost", "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method, Authorization: `Bearer ${bearer}` };
  if (name) headers["Mcp-Name"] = name;
  const response = await exports.default.fetch("http://localhost/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }) });
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return line ? JSON.parse(line.slice(6)) as any : text ? JSON.parse(text) as any : {};
}

describe("Stockroom Inventory MCP Apps", () => {
  it("supports stateless protocol discovery instead of the removed initialize handshake", async () => {
    const result = await call(0, "server/discover", "org-a", {});
    expect(result.result?.supportedVersions).toContain("2026-07-28");
    expect(result.result?._meta?.["io.modelcontextprotocol/serverInfo"]).toMatchObject({ name: "stockroom-inventory" });
    expect(result.result?.resultType).toBe("complete");
  });

  it("does not accept an unauthenticated production MCP request", async () => {
    const response = await exports.default.fetch("http://localhost/mcp", {
      method: "POST",
      headers: { Host: "localhost", "Content-Type": "application/json", "Mcp-Method": "tools/list" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(401);
  });

  it("fails closed when Live Demo Mode has no dedicated binding configured", async () => {
    const response = await exports.default.fetch("http://localhost/demo/session", {
      method: "POST",
      headers: { Host: "localhost", Origin: "http://localhost", "Content-Type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(503);
    expect(response.headers.has("Set-Cookie")).toBe(false);
  });

  it("reports no demo session without attempting database access", async () => {
    const response = await exports.default.fetch("http://localhost/demo/session", {
      method: "GET",
      headers: { Host: "localhost" },
    });
    expect(response.status).toBe(204);
  });

  it("fails closed when the demo MCP endpoint has no dedicated binding", async () => {
    const response = await exports.default.fetch("http://localhost/demo/mcp", {
      method: "POST",
      headers: { Host: "localhost", Origin: "http://localhost", "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", params: {} }),
    });
    expect(response.status).toBe(503);
  });

  it("links the live inventory dashboard tool to its UI resource", async () => {
    const result = await call(1, "tools/list", "org-a", {});
    const tools = (result.result?.tools ?? []) as Array<{ name: string; _meta?: { ui?: { resourceUri?: string } } }>;
    const tool = tools.find((item) => item.name === "show_inventory_dashboard");
    expect(tool?._meta?.ui?.resourceUri).toBe("ui://stockroom/inventory-dashboard.html");
  });
  it("lists the inventory tools", async () => {
    const result = await call(2, "tools/list", "org-a", {});
    const names = result.result?.tools?.map((tool: { name: string }) => tool.name) ?? [];
    expect(names).toContain("list_inventory");
    expect(names).toContain("list_suppliers");
    expect(names).toContain("adjust_stock");
    expect(names).toContain("draft_purchase_order");
    expect(names).not.toContain("demo_create_order");
  });
  it("serves every inventory screen as an MCP Apps resource", async () => {
    for (const uri of ["ui://stockroom/inventory-dashboard.html", "ui://stockroom/stock-table.html", "ui://stockroom/reorder-form.html", "ui://stockroom/purchase-order-card.html"]) {
      const result = await call(7, "resources/read", "org-a", { uri }, uri);
      expect(result.result?.contents?.[0]?.mimeType).toBe("text/html;profile=mcp-app");
    }
  });
});
