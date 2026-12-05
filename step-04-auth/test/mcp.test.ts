import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function call(id: number, method: string, authorization: string, params: Record<string, unknown> = {}, toolName?: string) {
  const headers: Record<string, string> = {
    Host: "localhost",
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": method,
    Authorization: `Bearer ${authorization}`,
  };
  if (toolName) headers["Mcp-Name"] = toolName;
  const response = await exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} },
      },
    }),
  });
  const text = await response.text();
  const dataLine = text.split("\n").find((line) => line.startsWith("data: "));
  const body = dataLine ? JSON.parse(dataLine.slice(6)) : text ? JSON.parse(text) : {};
  return { status: response.status, body };
}

describe("step-04 auth and tenant isolation", () => {
  it("requires a bearer token", async () => {
    const response = await exports.default.fetch("http://localhost/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("oauth-protected-resource");
  });

  it("creates and reads only the caller's note", async () => {
    const created = await call(1, "tools/call", "member-token", { name: "create_note", arguments: { title: "Private", text: "Member secret" } }, "create_note");
    expect(created.status).toBe(200);
    const note = created.body.result?.structuredContent?.note as { id: string };
    expect(note.id).toBeTruthy();
    const memberRead = await call(2, "resources/read", "member-token", { uri: `note://${note.id}` }, `note://${note.id}`);
    expect(memberRead.body.error).toBeUndefined();
    const otherRead = await call(3, "resources/read", "other-token", { uri: `note://${note.id}` }, `note://${note.id}`);
    expect(otherRead.body.error).toBeDefined();
  });

  it("denies the admin tool to a member", async () => {
    const response = await call(4, "tools/call", "member-token", { name: "list_company_members", arguments: {} }, "list_company_members");
    expect(response.body.result?.isError).toBe(true);
  });

  it("allows the admin tool to an admin", async () => {
    const response = await call(5, "tools/call", "admin-token", { name: "list_company_members", arguments: {} }, "list_company_members");
    expect(response.body.result?.isError).not.toBe(true);
  });
});
