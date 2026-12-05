import { createMcpHandler } from "agents/mcp/server";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";

const noteSchema = z.object({
  id: z.string(),
  title: z.string(),
  text: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type Note = z.infer<typeof noteSchema>;

const listNotesInputSchema = z.object({
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20)
    .describe("Maximum number of notes to return, from 1 to 100."),
  cursor: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Opaque cursor from a previous list_notes response."),
});

const listNotesOutputSchema = z.object({
  notes: z.array(noteSchema),
  cursor: z.string().nullable(),
});

const getNoteInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .describe("The note ID returned by list_notes or create_note."),
});

const getNoteOutputSchema = z.object({
  note: noteSchema,
});

const createNoteInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe("A short title describing the note."),
  text: z
    .string()
    .trim()
    .min(1)
    .max(5_000)
    .describe("The note text, with a maximum of 5,000 characters."),
});

const createNoteOutputSchema = z.object({
  note: noteSchema,
});

const deleteNoteInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .describe("The ID of the note to delete."),
});

const deleteNoteOutputSchema = z.object({
  id: z.string(),
  deleted: z.literal(true),
});

function noteKey(id: string): string {
  return `note:${id}`;
}

async function readNote(env: Env, id: string): Promise<Note | null> {
  const stored = await env.NOTES.get(noteKey(id), "text");
  if (!stored) {
    return null;
  }

  try {
    const parsed = noteSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function createServer(env: Env): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "0.1.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Notes",
      description:
        "List Stockroom account notes in short pages. Use this before get_note when the user names no note ID, and use get_note for one note's full text.",
      inputSchema: listNotesInputSchema,
      outputSchema: listNotesOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    async ({ limit, cursor }) => {
      const page = await env.NOTES.list({
        prefix: "note:",
        limit,
        cursor,
      });

      const notes = (
        await Promise.all(
          page.keys.map((key) => readNote(env, key.name.slice("note:".length))),
        )
      ).filter((note): note is Note => note !== null);

      const output = {
        notes,
        cursor: page.list_complete ? null : page.cursor,
      };

      return {
        content: [
          {
            type: "text",
            text: `Found ${notes.length} note${notes.length === 1 ? "" : "s"}.${page.list_complete ? "" : " More notes are available; use the returned cursor."}`,
          },
        ],
        structuredContent: output,
      };
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get Note",
      description:
        "Get one Stockroom account note by ID. Use list_notes first when the note ID is unknown; do not use this tool to create or change notes.",
      inputSchema: getNoteInputSchema,
      outputSchema: getNoteOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    async ({ id }) => {
      const note = await readNote(env, id);
      if (!note) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `No note was found with ID "${id}". Use list_notes to find valid note IDs.`,
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text",
            text: `${note.title}: ${note.text}`,
          },
        ],
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Note",
      description:
        "Create a Stockroom account note with a short title and note text. Use this only when the user asks to add or save a new note.",
      inputSchema: createNoteInputSchema,
      outputSchema: createNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ title, text }) => {
      const now = new Date().toISOString();
      const note: Note = {
        id: crypto.randomUUID(),
        title,
        text,
        createdAt: now,
        updatedAt: now,
      };

      await env.NOTES.put(noteKey(note.id), JSON.stringify(note));
      await server.sendResourceListChanged();

      return {
        content: [
          {
            type: "text",
            text: `Created note "${note.title}" with ID "${note.id}".`,
          },
        ],
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete Note",
      description:
        "Permanently delete one Stockroom account note by ID. Use list_notes or get_note first when the user has not identified the note clearly.",
      inputSchema: deleteNoteInputSchema,
      outputSchema: deleteNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
    },
    async ({ id }) => {
      const note = await readNote(env, id);
      if (!note) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `No note was found with ID "${id}". Use list_notes to find valid note IDs; nothing was deleted.`,
            },
          ],
        };
      }

      await env.NOTES.delete(noteKey(id));
      await server.sendResourceListChanged();
      const output = { id, deleted: true as const };

      return {
        content: [
          {
            type: "text",
            text: `Deleted note "${note.title}" (ID "${id}").`,
          },
        ],
        structuredContent: output,
      };
    },
  );

  const noteResourceTemplate = new ResourceTemplate("note://{id}", {
    list: async () => {
      const page = await env.NOTES.list({ prefix: "note:", limit: 100 });
      const resources = (
        await Promise.all(
          page.keys.map((key) =>
            readNote(env, key.name.slice("note:".length)),
          ),
        )
      ).filter((note): note is Note => note !== null);

      return {
        resources: resources.map((note) => ({
          uri: `note://${note.id}`,
          name: note.title,
          description: `Stockroom account note ${note.id}`,
          mimeType: "text/plain",
        })),
      };
    },
  });

  server.registerResource(
    "Stockroom Note",
    noteResourceTemplate,
    {
      title: "Stockroom Note",
      description: "A single Stockroom account note by ID.",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const id = String(variables.id ?? "");
      const note = await readNote(env, id);
      if (!note) {
        throw new Error(`No note was found with ID "${id}".`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: `${note.title}\n\n${note.text}`,
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Notes",
      description:
        "Create a weekly summary of Stockroom account notes, optionally filtering by a tag.",
      argsSchema: z.object({
        tag: z
          .string()
          .trim()
          .max(100)
          .optional()
          .describe("Optional tag to narrow the notes included in the summary."),
      }),
    },
    ({ tag }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Summarize my Stockroom account notes${tag ? ` tagged "${tag}"` : ""} for the past week. Use list_notes and get_note or attached note resources to read the notes. Keep the summary concise, identify actions and dates, and mark any unclear items.`,
          },
        },
      ],
    }),
  );

  return server;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      const mcpHandler = createMcpHandler((_context) => createServer(env), {
        route: "/mcp",
      });
      return mcpHandler(request, env, ctx);
    }
    return Promise.resolve(new Response("Not Found", { status: 404 }));
  },
} satisfies ExportedHandler<Env>;
