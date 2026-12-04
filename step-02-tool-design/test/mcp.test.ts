import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const PROTOCOL_VERSION = "2026-07-28";

interface JsonRpcResponse {
  jsonrpc: string;
  id: number;
  result?: {
    tools?: Array<{
      name: string;
      description?: string;
      inputSchema?: Record<string, unknown>;
      annotations?: Record<string, unknown>;
    }>;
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

  return {
    status: response.status,
    body: (await response.json()) as JsonRpcResponse,
  };
}

describe("learn-mcp-step-02 notes MCP server", () => {
  it("returns 404 for routes other than /mcp", async () => {
    const response = await exports.default.fetch("http://localhost/");
    expect(response.status).toBe(404);
  });

  it("lists all four notes tools with correct annotations", async () => {
    const { status, body } = await postMcp(1, "tools/list");

    expect(status).toBe(200);
    expect(body.error).toBeUndefined();

    const tools = body.result?.tools ?? [];
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "create_note",
      "delete_note",
      "get_note",
      "list_notes",
    ]);

    const listTool = tools.find((tool) => tool.name === "list_notes");
    const getTool = tools.find((tool) => tool.name === "get_note");
    const createTool = tools.find((tool) => tool.name === "create_note");
    const deleteTool = tools.find((tool) => tool.name === "delete_note");

    expect(listTool?.annotations?.readOnlyHint).toBe(true);
    expect(getTool?.annotations?.readOnlyHint).toBe(true);
    expect(createTool?.annotations?.readOnlyHint).toBe(false);
    expect(deleteTool?.annotations?.destructiveHint).toBe(true);
  });

  it("creates, gets, lists, and deletes a note", async () => {
    const create = await postMcp(
      2,
      "tools/call",
      {
        name: "create_note",
        arguments: {
          title: "Karachi Foods follow-up",
          text: "Send the price list on Friday.",
        },
      },
      "create_note",
    );

    expect(create.status).toBe(200);
    expect(create.body.result?.isError).not.toBe(true);

    const note = create.body.result?.structuredContent?.note as
      | {
          id: string;
          title: string;
          text: string;
          createdAt: string;
          updatedAt: string;
        }
      | undefined;

    expect(note).toBeDefined();
    expect(note?.title).toBe("Karachi Foods follow-up");
    expect(note?.text).toBe("Send the price list on Friday.");

    const get = await postMcp(
      3,
      "tools/call",
      { name: "get_note", arguments: { id: note?.id } },
      "get_note",
    );
    expect(get.status).toBe(200);
    expect(get.body.result?.isError).not.toBe(true);
    expect(get.body.result?.structuredContent?.note).toEqual(note);

    const list = await postMcp(
      4,
      "tools/call",
      { name: "list_notes", arguments: { limit: 100 } },
      "list_notes",
    );
    expect(list.status).toBe(200);
    expect(list.body.result?.isError).not.toBe(true);

    const listedNotes = list.body.result?.structuredContent?.notes as
      | Array<{ id: string }>
      | undefined;
    expect(listedNotes?.some((item) => item.id === note?.id)).toBe(true);

    const remove = await postMcp(
      5,
      "tools/call",
      { name: "delete_note", arguments: { id: note?.id } },
      "delete_note",
    );
    expect(remove.status).toBe(200);
    expect(remove.body.result?.isError).not.toBe(true);
    expect(remove.body.result?.structuredContent).toEqual({
      id: note?.id,
      deleted: true,
    });
  });

  it("returns recoverable errors for invalid input and missing notes", async () => {
    const invalid = await postMcp(
      6,
      "tools/call",
      {
        name: "create_note",
        arguments: { title: " ", text: "Text" },
      },
      "create_note",
    );
    expect(invalid.status).toBe(200);
    expect(invalid.body.result?.isError).toBe(true);

    const missingId = "missing-note-" + crypto.randomUUID();
    const missing = await postMcp(
      7,
      "tools/call",
      { name: "get_note", arguments: { id: missingId } },
      "get_note",
    );
    expect(missing.status).toBe(200);
    expect(missing.body.result?.isError).toBe(true);
    expect(missing.body.result?.content?.[0]?.text).toContain("list_notes");

    const deleteMissing = await postMcp(
      8,
      "tools/call",
      { name: "delete_note", arguments: { id: missingId } },
      "delete_note",
    );
    expect(deleteMissing.status).toBe(200);
    expect(deleteMissing.body.result?.isError).toBe(true);
    expect(deleteMissing.body.result?.content?.[0]?.text).toContain(
      "nothing was deleted",
    );
  });

  it("keeps 20 concurrent create responses isolated", async () => {
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        postMcp(
          101 + index,
          "tools/call",
          {
            name: "create_note",
            arguments: {
              title: `Concurrent note ${String(index + 1).padStart(2, "0")}`,
              text: `Response isolation text ${index + 1}`,
            },
          },
          "create_note",
        ),
      ),
    );

    expect(responses).toHaveLength(20);

    const createdIds: string[] = [];
    for (const [index, response] of responses.entries()) {
      expect(response.status).toBe(200);
      expect(response.body.id).toBe(101 + index);
      expect(response.body.result?.isError).not.toBe(true);

      const note = response.body.result?.structuredContent?.note as
        | { id: string; title: string; text: string }
        | undefined;
      expect(note).toBeDefined();
      expect(note?.title).toBe(
        `Concurrent note ${String(index + 1).padStart(2, "0")}`,
      );
      expect(note?.text).toBe(`Response isolation text ${index + 1}`);
      createdIds.push(note?.id ?? "");
    }

    expect(new Set(createdIds).size).toBe(20);

    await Promise.all(
      createdIds.map((id) =>
        postMcp(
          201,
          "tools/call",
          { name: "delete_note", arguments: { id } },
          "delete_note",
        ),
      ),
    );
  });
});
