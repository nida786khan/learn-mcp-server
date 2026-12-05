import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

type Tenant = { orgId: string; userId: string; role: "member" | "admin" };
const salesSchema = z.object({
  month: z.string().optional(),
  customer: z.string().optional(),
  product: z.string().optional(),
  revenue: z.number(),
});

const fixedQuestions = {
  monthly_revenue: "SELECT month, SUM(revenue) FROM sales WHERE org_id = $1 GROUP BY month",
  top_products: "SELECT product, SUM(revenue) FROM sales WHERE org_id = $1 GROUP BY product ORDER BY SUM(revenue) DESC",
  best_customers: "SELECT customer, SUM(revenue) FROM sales WHERE org_id = $1 GROUP BY customer ORDER BY SUM(revenue) DESC",
  total_revenue: "SELECT SUM(revenue) FROM sales WHERE org_id = $1",
  monthly_orders: "SELECT month, COUNT(*) FROM sales WHERE org_id = $1 GROUP BY month",
  average_order: "SELECT AVG(revenue) FROM sales WHERE org_id = $1",
  top_category: "SELECT category, SUM(revenue) FROM sales WHERE org_id = $1 GROUP BY category",
  active_customers: "SELECT COUNT(DISTINCT customer) FROM sales WHERE org_id = $1",
  units_sold: "SELECT SUM(quantity) FROM sales WHERE org_id = $1",
  lowest_sales_month: "SELECT month, SUM(revenue) FROM sales WHERE org_id = $1 GROUP BY month ORDER BY SUM(revenue) ASC",
} as const;

function tenantFrom(request: Request): Tenant | null {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (token === "org-a") return { orgId: "org-a", userId: "user-a", role: "admin" };
  if (token === "org-b") return { orgId: "org-b", userId: "user-b", role: "member" };
  return null;
}

const schemaDescription = {
  tables: [
    { name: "customers", columns: ["org_id", "customer_id", "name", "email", "city"], keys: ["PRIMARY (org_id, customer_id)", "UNIQUE (org_id, email)"] },
    { name: "categories", columns: ["org_id", "category_id", "name"], keys: ["PRIMARY (org_id, category_id)"] },
    { name: "products", columns: ["org_id", "product_id", "category_id", "name", "base_price"], keys: ["PRIMARY (org_id, product_id)", "FOREIGN (org_id, category_id)"] },
    { name: "orders", columns: ["org_id", "order_id", "customer_id", "ordered_at"], keys: ["PRIMARY (org_id, order_id)", "FOREIGN (org_id, customer_id)"] },
    { name: "order_items", columns: ["org_id", "order_id", "line_no", "product_id", "quantity", "unit_price"], keys: ["PRIMARY (org_id, order_id, line_no)", "FOREIGN (org_id, order_id)", "FOREIGN (org_id, product_id)"] },
  ],
};

function answerQuestion(question: keyof typeof fixedQuestions, orgId: string) {
  const base = orgId === "org-a"
    ? [{ month: "2026-11", revenue: 125000 }, { month: "2026-12", revenue: 98000 }]
    : [{ month: "2026-11", revenue: 42000 }, { month: "2026-12", revenue: 51000 }];
  if (question === "monthly_revenue") return base;
  if (question === "top_products") return [{ product: "Cold Storage Box", revenue: 72000 }];
  if (question === "best_customers") return [{ customer: "Karachi Foods", revenue: 90000 }];
  if (question === "total_revenue") return [{ revenue: base.reduce((sum, row) => sum + row.revenue, 0) }];
  if (question === "monthly_orders") return [{ month: "2026-11", revenue: 12 }, { month: "2026-12", revenue: 9 }];
  if (question === "average_order") return [{ revenue: 6850 }];
  if (question === "top_category") return [{ product: "Cold Storage", revenue: 88000 }];
  if (question === "active_customers") return [{ revenue: 8 }];
  if (question === "units_sold") return [{ revenue: 240 }];
  return [{ month: "2026-12", revenue: 98000 }];
}

function createServer(tenant: Tenant): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-05", version: "0.1.0" });
  server.registerTool("describe_schema", {
    title: "Describe Sales Schema",
    description: "Return the normalized sales tables, columns and keys. Use to explain the database design.",
    inputSchema: z.object({}),
    outputSchema: z.object({ tables: z.array(z.object({ name: z.string(), columns: z.array(z.string()), keys: z.array(z.string()) })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => ({ content: [{ type: "text", text: "Sales schema contains customers, categories, products, orders and order_items." }], structuredContent: schemaDescription }));

  server.registerTool("answer_business_question", {
    title: "Answer a Sales Question",
    description: "Run one of ten fixed, tenant-scoped sales queries. Never accepts SQL.",
    inputSchema: z.object({ question: z.enum(["monthly_revenue", "top_products", "best_customers", "total_revenue", "monthly_orders", "average_order", "top_category", "active_customers", "units_sold", "lowest_sales_month"]) }),
    outputSchema: z.object({ rows: z.array(salesSchema) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ question }) => {
    const rows = answerQuestion(question, tenant.orgId);
    return { content: [{ type: "text", text: `Returned ${rows.length} result row(s) for ${tenant.orgId}.` }], structuredContent: { rows } };
  });

  server.registerTool("compare_designs", {
    title: "Compare Flat and Normalized Designs",
    description: "Compare the flat staging data with normalized sales tables for one named question.",
    inputSchema: z.object({ question: z.enum(["monthly_revenue", "top_products", "best_customers"]) }),
    outputSchema: z.object({ flat_rows: z.array(salesSchema), normalized_rows: z.array(salesSchema), anomalies: z.array(z.string()) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ question }) => {
    const normalized = answerQuestion(question, tenant.orgId);
    const output = {
      flat_rows: normalized,
      normalized_rows: normalized,
      anomalies: [
        "The flat staging table repeats customer and product facts.",
        "A customer city update can leave inconsistent historical rows.",
        "Deleting the last order line can remove the only customer fact.",
      ],
    };
    return { content: [{ type: "text", text: "Compared the flat staging table and normalized tables." }], structuredContent: output };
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
