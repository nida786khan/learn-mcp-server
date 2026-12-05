import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { deterministicEmbed } from "../src/index";

async function call(id: number, token: string, toolName: string, argumentsValue: Record<string, unknown>) {
  const response = await exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers: { Host: "localhost", "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": toolName, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: toolName, arguments: argumentsValue, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }),
  });
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return line ? JSON.parse(line.slice(6)) as any : text ? JSON.parse(text) as any : {};
}

describe("step-08 semantic search", () => {
  it("creates 1,024-dimensional deterministic embeddings", () => {
    const vector = deterministicEmbed("Cold storage policy");
    expect(vector).toHaveLength(1024);
    expect(vector.every((value) => Number.isFinite(value))).toBe(true);
  });
  it("returns only the caller's policy passage", async () => {
    const a = await call(1, "org-a", "search_sales_policy", { question: "What discount for a new customer?" });
    const b = await call(2, "org-b", "search_sales_policy", { question: "What discount for a new customer?" });
    expect(a.result?.structuredContent?.passages[0].content).toContain("10 percent");
    expect(b.result?.structuredContent?.passages[0].content).toContain("5 percent");
  });
  it("abstains for an off-topic question", async () => {
    const result = await call(3, "org-a", "search_sales_policy", { question: "How does weather affect a volcano?" });
    expect(result.result?.structuredContent?.abstained).toBe(true);
  });
  it("finds a product by meaning", async () => {
    const result = await call(4, "org-a", "find_products", { query: "something for keeping vaccines cold" });
    expect(result.result?.structuredContent?.products[0].sku).toBe("SKU-4471-B");
  });
  it("denies policy writes to a member", async () => {
    const result = await call(5, "org-b", "add_policy_document", { document: "test.md", content: "Rule 1" });
    expect(result.result?.isError).toBe(true);
  });
});
