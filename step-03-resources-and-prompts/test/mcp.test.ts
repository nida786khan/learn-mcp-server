import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const PROTOCOL_VERSION = "2026-07-28";

interface JsonRpcResponse {
  jsonrpc: string;
  id: number;
  result?: {
    tools?: Array<{ name: string; annotations?: Record<string, unknown> }>;
    resources?: Array<{ uri: string; name?: string }>;
    resourceTemplates?: Array<{ uriTemplate: string }>;
    prompts?: Array<{ name: string }>;
    content?: Array<{ type: string; text?: string }>;
    contents?: Array<{ uri: string; mimeType?: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  error?: { code: number; message: string };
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
        _meta: {
          "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
  return {
    status: response.status,
    body: (await response.json()) as JsonRpcResponse,
  };
}

describe("learn-mcp-step-03 resources and prompts", () => {
  it("returns 404 outside /mcp", async () => {
    const response = await exports.default.fetch("http://localhost/");
    expect(response.status).toBe(404);
  });

  it("lists the four notes tools", async () => {
    const { status, body } = await postMcp(1, "tools/list");
    expect(status).toBe(200);
    expect(body.error).toBeUndefined();
    expect(body.result?.tools?.map((tool) => tool.name).sort()).toEqual([
      "create_note",
      "delete_note",
      "get_note",
      "list_notes",
    ]);
  });

  it("creates a note and exposes it as a resource", async () => {
    const create = await postMcp(
      2,
      "tools/call",
      {
        name: "create_note",
        arguments: {
          title: "Karachi Foods",
          text: "Send a price list on Friday.",
        },
      },
      "create_note",
    );
    expect(create.status).toBe(200);
    expect(create.body.result?.isError).not.toBe(true);
    const note = create.body.result?.structuredContent?.note as
      | { id: string; title: string; text: string }
      | undefined;
    expect(note?.id).toBeTruthy();

    const list = await postMcp(3, "resources/list");
    expect(list.status).toBe(200);
    expect(
      list.body.result?.resources?.some(
        (resource) => resource.uri === `note://${note?.id}`,
      ),
    ).toBe(true);

    const read = await postMcp(
      4,
      "resources/read",
      { uri: `note://${note?.id}` },
      `note://${note?.id}`,
    );
    expect(read.status).toBe(200);
    expect(read.body.result?.contents?.[0]?.text).toContain("price list");

    const templates = await postMcp(5, "resources/templates/list");
    expect(templates.status).toBe(200);
    expect(templates.body.result?.resourceTemplates).toBeDefined();
  });

  it("lists and gets the summarize_notes prompt", async () => {
    const list = await postMcp(6, "prompts/list");
    expect(list.status).toBe(200);
    expect(list.body.result?.prompts?.some((prompt) => prompt.name === "summarize_notes")).toBe(
      true,
    );

    const get = await postMcp(
      7,
      "prompts/get",
      {
        name: "summarize_notes",
        arguments: { tag: "sales" },
      },
      "summarize_notes",
    );
    expect(get.status).toBe(200);
    expect(get.body.error).toBeUndefined();
  });

  it("returns a recoverable missing-note resource error", async () => {
    const read = await postMcp(
      8,
      "resources/read",
      { uri: "note://missing-note" },
      "note://missing-note",
    );
    expect(read.status).toBe(200);
    expect(read.body.error).toBeDefined();
  });

  it("keeps concurrent create results isolated", async () => {
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        postMcp(
          101 + index,
          "tools/call",
          {
            name: "create_note",
            arguments: {
              title: `Concurrent ${index + 1}`,
              text: `Text ${index + 1}`,
            },
          },
          "create_note",
        ),
      ),
    );
    const ids = responses.map((response) => {
      const note = response.body.result?.structuredContent?.note as
        | { id: string }
        | undefined;
      return note?.id;
    });
    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(new Set(ids).size).toBe(20);
  });
});
