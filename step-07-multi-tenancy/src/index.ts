import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { tenantKey, type TenantContext } from "./tenant";

const memberships: Record<string, Array<{ orgId: string; role: "member" | "admin"; removed?: boolean }>> = {
  "user-a": [{ orgId: "org-a", role: "admin" }, { orgId: "org-b", role: "member" }],
  "user-b": [{ orgId: "org-b", role: "admin" }],
};

function resolveTenant(request: Request): TenantContext | null {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (token === "a") return { orgId: "org-a", userId: "user-a", role: memberships["user-a"][0].role, tier: "shared" };
  if (token === "b") return { orgId: "org-b", userId: "user-b", role: "admin", tier: "enterprise" };
  if (token === "removed-a") return null;
  return null;
}

const settingsSchema = z.object({ currency: z.string().length(3), fiscalYearStart: z.string().regex(/^\d{2}-\d{2}$/), salesThreshold: z.number().positive() });

function createServer(env: Env, ctx: TenantContext): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-07", version: "0.1.0" });
  server.registerTool("list_my_companies", {
    title: "List My Companies",
    description: "List companies the signed-in user belongs to. Reconnect to work in another company.",
    inputSchema: z.object({}),
    outputSchema: z.object({ companies: z.array(z.object({ orgId: z.string(), role: z.enum(["member", "admin"]) })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    const companies = memberships[ctx.userId].filter((membership) => !membership.removed).map(({ orgId, role }) => ({ orgId, role }));
    return { content: [{ type: "text", text: "Reconnect the connector token to switch companies." }], structuredContent: { companies } };
  });
  server.registerTool("get_company_settings", {
    title: "Get Company Settings",
    description: "Get settings for the company in the verified token.",
    inputSchema: z.object({}),
    outputSchema: settingsSchema,
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    const cached = await env.TENANT_CONFIG.get(tenantKey(ctx, "settings"), "json");
    const settings = cached ?? { currency: "USD", fiscalYearStart: "01-01", salesThreshold: 10000 };
    return { content: [{ type: "text", text: "Company settings loaded." }], structuredContent: settingsSchema.parse(settings) };
  });
  server.registerTool("update_company_settings", {
    title: "Update Company Settings",
    description: "Admin-only: update currency, fiscal year start and sales threshold.",
    inputSchema: settingsSchema,
    outputSchema: settingsSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async (settings) => {
    if (ctx.role !== "admin") return { isError: true, content: [{ type: "text", text: "Forbidden: admin role required." }] };
    await env.TENANT_CONFIG.put(tenantKey(ctx, "settings"), JSON.stringify(settings));
    return { content: [{ type: "text", text: "Company settings updated." }], structuredContent: settings };
  });
  server.registerTool("invite_member", {
    title: "Invite Member",
    description: "Admin-only: invite a signed-in user with a matching verified email.",
    inputSchema: z.object({ email: z.string().email(), role: z.enum(["member", "admin"]).default("member") }),
    outputSchema: z.object({ invited: z.literal(true), email: z.string().email() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async ({ email }) => {
    if (ctx.role !== "admin") return { isError: true, content: [{ type: "text", text: "Forbidden: admin role required." }] };
    return { content: [{ type: "text", text: "Invitation created; the invitee must accept on a signed-in page." }], structuredContent: { invited: true as const, email } };
  });
  server.registerTool("remove_member", {
    title: "Remove Member",
    description: "Admin-only: remove a member, revoked on their next call.",
    inputSchema: z.object({ userId: z.string().min(1).max(128) }),
    outputSchema: z.object({ removed: z.literal(true), userId: z.string() }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  }, async ({ userId }) => {
    if (ctx.role !== "admin") return { isError: true, content: [{ type: "text", text: "Forbidden: admin role required." }] };
    const member = memberships[userId];
    if (member) member.forEach((item) => { if (item.orgId === ctx.orgId) item.removed = true; });
    return { content: [{ type: "text", text: "Member removed." }], structuredContent: { removed: true as const, userId } };
  });
  return server;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (new URL(request.url).pathname !== "/mcp") return Promise.resolve(new Response("Not Found", { status: 404 }));
    const tenant = resolveTenant(request);
    if (!tenant) return Promise.resolve(new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
    const handler = createMcpHandler(() => createServer(env, tenant), { route: "/mcp" });
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
