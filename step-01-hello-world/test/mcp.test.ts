import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const PROTOCOL_VERSION = "2026-07-28";

interface JsonRpcResponse {
  jsonrpc: string;
  id: number;
  result?: {
    tools?: Array<{ name: string; description?: string }>;
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  error?: {
    code: number;
    message: string;
  };
}

async function postMcp(
  id: number,
  method: string,
  params: Record<string, unknown> = {},
  toolName?: string,
): Promise<{ status: number; body: JsonRpcResponse }> {
  const headers: Record<string, string> = {
    Host: "localhost",
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": PROTOCOL_VERSION,
    "Mcp-Method": method,
  };

  if (toolName !== undefined) {
    headers["Mcp-Name"] = toolName;
  }

  const response = await exports.default.fetch("http://localhost/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });

  const body = (await response.json()) as JsonRpcResponse;
  return { status: response.status, body };
}

describe("learn-mcp-step-01 MCP server", () => {
  it("returns 404 for routes other than /mcp", async () => {
    const response = await exports.default.fetch("http://localhost/");
    expect(response.status).toBe(404);
  });

  it("lists greet and get_time tools", async () => {
    const { status, body } = await postMcp(1, "tools/list");

    expect(status).toBe(200);
    expect(body.id).toBe(1);
    expect(body.error).toBeUndefined();

    const toolNames = body.result?.tools?.map((t) => t.name) ?? [];
    expect(toolNames).toContain("greet");
    expect(toolNames).toContain("get_time");
  });

  it("calls greet and returns structured content", async () => {
    const { status, body } = await postMcp(
      2,
      "tools/call",
      { name: "greet", arguments: { name: "Ada" } },
      "greet",
    );

    expect(status).toBe(200);
    expect(body.id).toBe(2);
    expect(body.result?.isError).not.toBe(true);
    expect(body.result?.content?.[0]?.text).toContain("Ada");
    expect(body.result?.structuredContent).toEqual({
      greeting: "Hello, Ada! Welcome to Stockroom.",
    });
  });

  it("calls get_time with default UTC, explicit timezone, and invalid timezone", async () => {
    const utcRes = await postMcp(
      3,
      "tools/call",
      { name: "get_time", arguments: {} },
      "get_time",
    );
    expect(utcRes.status).toBe(200);
    expect(utcRes.body.result?.isError).not.toBe(true);
    expect(utcRes.body.result?.structuredContent?.timezone).toBe("UTC");

    const karachiRes = await postMcp(
      4,
      "tools/call",
      { name: "get_time", arguments: { timezone: "Asia/Karachi" } },
      "get_time",
    );
    expect(karachiRes.status).toBe(200);
    expect(karachiRes.body.result?.isError).not.toBe(true);
    expect(karachiRes.body.result?.structuredContent?.timezone).toBe(
      "Asia/Karachi",
    );

    const badRes = await postMcp(
      5,
      "tools/call",
      { name: "get_time", arguments: { timezone: "Invalid/Timezone" } },
      "get_time",
    );
    expect(badRes.status).toBe(200);
    expect(badRes.body.result?.isError).toBe(true);
    expect(badRes.body.result?.content?.[0]?.text).toContain(
      "Invalid IANA timezone",
    );
  });

  it("keeps no shared state across 20 concurrent greet calls", async () => {
    const names = Array.from(
      { length: 20 },
      (_, index) => `User-${String(index + 1).padStart(2, "0")}`,
    );

    const responses = await Promise.all(
      names.map((name, index) => {
        const requestId = 101 + index;
        return postMcp(
          requestId,
          "tools/call",
          { name: "greet", arguments: { name } },
          "greet",
        ).then((res) => ({ requestId, name, ...res }));
      }),
    );

    expect(responses).toHaveLength(20);

    for (const item of responses) {
      expect(item.status).toBe(200);
      expect(item.body.jsonrpc).toBe("2.0");
      expect(item.body.id).toBe(item.requestId);
      expect(item.body.error).toBeUndefined();
      expect(item.body.result?.isError).not.toBe(true);

      const text = item.body.result?.content?.[0]?.text ?? "";
      const greeting = String(
        item.body.result?.structuredContent?.greeting ?? "",
      );

      expect(text).toContain(item.name);
      expect(greeting).toBe(`Hello, ${item.name}! Welcome to Stockroom.`);

      for (const otherName of names) {
        if (otherName !== item.name) {
          expect(text).not.toContain(otherName);
          expect(greeting).not.toContain(otherName);
        }
      }
    }
  });
});
