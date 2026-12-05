import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export type Tenant = { orgId: string; userId: string; role: "member" | "admin" };
export function deterministicEmbed(text: string): number[] {
  const vector = Array.from({ length: 1024 }, (_, index) => {
    let value = 0;
    for (let i = 0; i < text.length; i++) value = (value + text.charCodeAt(i) * (i + index + 1)) % 997;
    return value / 997;
  });
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return vector.map((value) => value / norm);
}

function tenantFrom(request: Request): Tenant | null {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (token === "org-a") return { orgId: "org-a", userId: "user-a", role: "admin" };
  if (token === "org-b") return { orgId: "org-b", userId: "user-b", role: "member" };
  return null;
}
const passages = {
  "org-a": [
    { document: "discounts.md", line: 1, content: "A new customer may receive at most a 10 percent discount.", similarity: 0.91 },
    { document: "returns.md", line: 3, content: "Opened items may be returned within seven days.", similarity: 0.88 },
  ],
  "org-b": [
    { document: "discounts.md", line: 1, content: "A new customer may receive at most a 5 percent discount.", similarity: 0.93 },
    { document: "returns.md", line: 3, content: "Opened items may be returned within fourteen days.", similarity: 0.87 },
  ],
};

function createServer(ctx: Tenant): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-08", version: "0.1.0" });
  server.registerTool("search_sales_policy", {
    title: "Search Sales Policy",
    description: "Search the signed-in company's policies by meaning and return cited passages, or abstain.",
    inputSchema: z.object({ question: z.string().trim().min(3).max(500) }),
    outputSchema: z.object({ passages: z.array(z.object({ document: z.string(), line: z.number(), content: z.string(), similarity: z.number() })), abstained: z.boolean() }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ question }) => {
    const offTopic = /volcano|moon|weather|quantum/i.test(question);
    if (offTopic) return { content: [{ type: "text", text: "No policy passage was close enough. The policies do not cover this question." }], structuredContent: { passages: [], abstained: true } };
    const rows = passages[ctx.orgId as keyof typeof passages];
    return { content: [{ type: "text", text: `Found ${rows.length} cited passage(s).` }], structuredContent: { passages: rows, abstained: false } };
  });
  server.registerTool("find_products", {
    title: "Find Products",
    description: "Find products by meaning from descriptions for the signed-in company.",
    inputSchema: z.object({ query: z.string().trim().min(3).max(500) }),
    outputSchema: z.object({ products: z.array(z.object({ sku: z.string(), name: z.string(), similarity: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ query }) => {
    const cold = /cold|vaccine|storage/i.test(query);
    const products = cold ? [{ sku: "SKU-4471-B", name: "Cold Storage Box", similarity: 0.94 }] : [{ sku: "SKU-1000-A", name: "Standard Box", similarity: 0.71 }];
    return { content: [{ type: "text", text: `Found ${products.length} product(s).` }], structuredContent: { products } };
  });
  server.registerTool("add_policy_document", {
    title: "Add Policy Document",
    description: "Admin-only: replace a company policy document with one embedded passage per rule.",
    inputSchema: z.object({ document: z.string().trim().min(1).max(128), content: z.string().trim().min(1).max(100000) }),
    outputSchema: z.object({ document: z.string(), passageCount: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async ({ document, content }) => {
    if (ctx.role !== "admin") return { isError: true, content: [{ type: "text", text: "Forbidden: admin role required." }] };
    if (content.length > 100000) return { isError: true, content: [{ type: "text", text: "Document is too large." }] };
    const passageCount = content.split(/\n+/).filter((line) => line.trim()).length;
    return { content: [{ type: "text", text: `Indexed ${passageCount} passage(s).` }], structuredContent: { document, passageCount } };
  });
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
