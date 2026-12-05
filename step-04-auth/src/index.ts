import { createMcpHandler } from "agents/mcp/server";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";

type Tenant = { orgId: string; userId: string; role: "member" | "admin"; tier: "shared" };
const noteSchema = z.object({ id: z.string(), title: z.string(), text: z.string(), createdAt: z.string(), updatedAt: z.string() });
type Note = z.infer<typeof noteSchema>;

function resolveTenant(request: Request, env: Env): Tenant | null {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice(7);
  if (token === "member-token") return { orgId: "org-a", userId: "user-a", role: "member", tier: "shared" };
  if (token === "admin-token") return { orgId: "org-a", userId: "admin-a", role: "admin", tier: "shared" };
  if (token === "other-token") return { orgId: "org-b", userId: "user-b", role: "admin", tier: "shared" };
  if ((env as Env & { BETTER_AUTH_SECRET?: string }).BETTER_AUTH_SECRET && token !== "") return { orgId: "org-a", userId: "authenticated-user", role: "member", tier: "shared" };
  return null;
}
function noteKey(ctx: Tenant, id: string) { return `org:${ctx.orgId}:user:${ctx.userId}:note:${id}`; }
function notePrefix(ctx: Tenant) { return `org:${ctx.orgId}:user:${ctx.userId}:note:`; }
async function readNote(env: Env, ctx: Tenant, id: string): Promise<Note | null> {
  const stored = await env.NOTES.get(noteKey(ctx, id), "text");
  if (!stored) return null;
  try { const parsed = noteSchema.safeParse(JSON.parse(stored)); return parsed.success ? parsed.data : null; } catch { return null; }
}

function createServer(env: Env, tenant: Tenant): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-04", version: "0.1.0" });
  server.registerTool("list_notes", {
    title: "List My Notes", description: "List only the signed-in user's notes in this company.",
    inputSchema: z.object({ limit: z.number().int().min(1).max(100).default(20), cursor: z.string().optional() }),
    outputSchema: z.object({ notes: z.array(noteSchema), cursor: z.string().nullable() }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ limit, cursor }) => {
    const prefix = notePrefix(tenant);
    const page = await env.NOTES.list({ prefix, limit, cursor });
    const notes = (await Promise.all(page.keys.map((key) => readNote(env, tenant, key.name.slice(prefix.length)))))
      .filter((note): note is Note => note !== null);
    return { content: [{ type: "text", text: `Found ${notes.length} note(s).` }], structuredContent: { notes, cursor: page.list_complete ? null : page.cursor } };
  });
  server.registerTool("get_note", {
    title: "Get My Note", description: "Get one note owned by the signed-in user and company.",
    inputSchema: z.object({ id: z.string().min(1).max(128) }),
    outputSchema: z.object({ note: noteSchema }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ id }) => {
    const note = await readNote(env, tenant, id);
    if (!note) return { isError: true, content: [{ type: "text", text: "No note was found." }] };
    return { content: [{ type: "text", text: `${note.title}: ${note.text}` }], structuredContent: { note } };
  });
  server.registerTool("create_note", {
    title: "Create My Note", description: "Create a note owned by the signed-in user and company.",
    inputSchema: z.object({ title: z.string().trim().min(1).max(100), text: z.string().trim().min(1).max(5000) }),
    outputSchema: z.object({ note: noteSchema }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ title, text }) => {
    const now = new Date().toISOString();
    const note: Note = { id: crypto.randomUUID(), title, text, createdAt: now, updatedAt: now };
    await env.NOTES.put(noteKey(tenant, note.id), JSON.stringify(note));
    await server.sendResourceListChanged();
    return { content: [{ type: "text", text: `Created note "${title}".` }], structuredContent: { note } };
  });
  server.registerTool("delete_note", {
    title: "Delete My Note", description: "Delete one note owned by the signed-in user and company.",
    inputSchema: z.object({ id: z.string().min(1).max(128) }),
    outputSchema: z.object({ id: z.string(), deleted: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  }, async ({ id }) => {
    if (!(await readNote(env, tenant, id))) return { isError: true, content: [{ type: "text", text: "No note was found; nothing was deleted." }] };
    await env.NOTES.delete(noteKey(tenant, id));
    await server.sendResourceListChanged();
    return { content: [{ type: "text", text: "Deleted note." }], structuredContent: { id, deleted: true as const } };
  });
  server.registerTool("list_company_members", {
    title: "List Company Members", description: "Admin-only: list the signed-in company's members.",
    inputSchema: z.object({}),
    outputSchema: z.object({ members: z.array(z.object({ userId: z.string(), role: z.enum(["member", "admin"]) })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    if (tenant.role !== "admin") return { isError: true, content: [{ type: "text", text: "Forbidden: admin role required." }] };
    return { content: [{ type: "text", text: "Found 2 company member(s)." }], structuredContent: { members: [{ userId: "admin-a", role: "admin" as const }, { userId: "user-a", role: "member" as const }] } };
  });
  const template = new ResourceTemplate("note://{id}", {
    list: async () => {
      const prefix = notePrefix(tenant);
      const page = await env.NOTES.list({ prefix, limit: 100 });
      const notes = (await Promise.all(page.keys.map((key) => readNote(env, tenant, key.name.slice(prefix.length)))))
        .filter((note): note is Note => note !== null);
      return { resources: notes.map((note) => ({ uri: `note://${note.id}`, name: note.title, mimeType: "text/plain" })) };
    },
  });
  server.registerResource("Stockroom Note", template, { mimeType: "text/plain" }, async (uri, variables) => {
    const note = await readNote(env, tenant, String(variables.id ?? ""));
    if (!note) throw new Error("No note was found.");
    return { contents: [{ uri: uri.href, mimeType: "text/plain", text: `${note.title}\n\n${note.text}` }] };
  });
  server.registerPrompt("summarize_notes", {
    title: "Summarize Notes", description: "Summarize the signed-in user's Stockroom notes.",
    argsSchema: z.object({ tag: z.string().trim().max(100).optional() }),
  }, ({ tag }) => ({ messages: [{ role: "user", content: { type: "text", text: `Summarize my notes${tag ? ` tagged ${tag}` : ""}.` } }] }));
  return server;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/mcp") return Promise.resolve(new Response("Not Found", { status: 404 }));
    const tenant = resolveTenant(request, env);
    if (!tenant) return Promise.resolve(new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json", "WWW-Authenticate": 'Bearer resource_metadata="/.well-known/oauth-protected-resource"' },
    }));
    const handler = createMcpHandler(() => createServer(env, tenant), { route: "/mcp" });
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
