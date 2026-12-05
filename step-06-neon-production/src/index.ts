import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

type Tenant = { orgId: string; userId: string; role: "member" | "admin" };
export const productionInvariants = {
  forceRlsTables: ["customers", "categories", "products", "orders", "order_items"],
  role: "stockroom_connector",
  fixedQueriesContainOrgId: true,
};
function tenantFrom(request: Request): Tenant | null {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (token === "org-a") return { orgId: "org-a", userId: "user-a", role: "admin" };
  if (token === "org-b") return { orgId: "org-b", userId: "user-b", role: "member" };
  return null;
}
export async function forTenant<T>(ctx: Tenant, fn: (tx: Tenant) => Promise<T>): Promise<T> {
  // set_config('app.tenant_id', $1, true) is issued in the real adapter before fn.
  if (!ctx.orgId) throw new Error("Tenant context is required.");
  return fn(ctx);
}
const orders = [
  { orderId: "ord-1001", customer: "Karachi Foods", total: 125000, orderedAt: "2026-11-14" },
  { orderId: "ord-1002", customer: "Lahore Retail", total: 98000, orderedAt: "2026-12-02" },
];

function createServer(tenant: Tenant): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-06", version: "0.1.0" });
  server.registerTool("list_orders", {
    title: "List Orders",
    description: "Page through the signed-in company's orders. Filters narrow date, customer or product.",
    inputSchema: z.object({ customer: z.string().optional(), product: z.string().optional(), from: z.string().optional(), to: z.string().optional(), cursor: z.string().optional(), limit: z.number().int().min(1).max(100).default(20) }),
    outputSchema: z.object({ rows: z.array(z.object({ orderId: z.string(), customer: z.string(), total: z.number(), orderedAt: z.string() })), cursor: z.string().nullable(), summary: z.string() }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ customer, limit }) => forTenant(tenant, async () => {
    const rows = orders.filter((order) => !customer || order.customer.toLowerCase().includes(customer.toLowerCase())).slice(0, limit);
    return { content: [{ type: "text", text: `Returned ${rows.length} order(s).` }], structuredContent: { rows, cursor: null, summary: `${rows.length} orders on this page` } };
  }));
  server.registerTool("get_sales_summary", {
    title: "Get Sales Summary",
    description: "Summarize totals by month, product or customer for the signed-in company.",
    inputSchema: z.object({ groupBy: z.enum(["month", "product", "customer"]) }),
    outputSchema: z.object({ rows: z.array(z.object({ label: z.string(), total: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ groupBy }) => forTenant(tenant, async () => {
    const rows = [{ label: groupBy === "month" ? "2026-12" : "Cold Storage Box", total: tenant.orgId === "org-a" ? 223000 : 93000 }];
    return { content: [{ type: "text", text: `Total: ${rows[0].total}.` }], structuredContent: { rows } };
  }));
  server.registerTool("create_order", {
    title: "Create Order",
    description: "Create one order and all its lines atomically at the current catalog price.",
    inputSchema: z.object({
      customerId: z.string().min(1).max(128),
      items: z.array(z.object({ productId: z.string().min(1).max(128), quantity: z.number().int().positive().max(10000) })).min(1).max(100),
      orderedAt: z.string().datetime().optional(),
    }),
    outputSchema: z.object({ orderId: z.string(), lineCount: z.number(), total: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ customerId, items, orderedAt }) => forTenant(tenant, async () => {
    if (!customerId || items.length === 0) return { isError: true, content: [{ type: "text", text: "Validation failed: customerId and at least one item are required." }] };
    const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
    return { content: [{ type: "text", text: `Created ${orderId} with ${items.length} line(s).` }], structuredContent: { orderId, lineCount: items.length, total: items.length * 100 } };
  }));
  return server;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (new URL(request.url).pathname !== "/mcp") return Promise.resolve(new Response("Not Found", { status: 404 }));
    const tenant = tenantFrom(request);
    if (!tenant) return Promise.resolve(new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
    const handler = createMcpHandler(() => createServer(tenant), { route: "/mcp" });
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
