import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  DEMO_CATEGORIES,
  type DemoCustomerRecord,
  type DemoInvoiceRecord,
  type DemoOrderRecord,
  type DemoProductRecord,
  type DemoPurchaseOrderRecord,
  type DemoSupplierRecord,
} from "./demoCatalog";
import { callDemoStore, type DemoEventRecord, type DemoOverviewData } from "./demoStore";
import { callUserState } from "./userStateClient";

export function registerDemoMcpTools(
  server: McpServer,
  ctx: { orgId: string; userId: string; role: "member" | "admin" },
  env: Env,
): void {
  const stateContext = { ...ctx, tier: "shared" as const };

  server.registerTool("demo_list_products", {
    title: "List Demo Products",
    description: "DEMO: Search, filter, sort, and paginate across the isolated 160+ product demo catalog.",
    inputSchema: z.strictObject({
      search: z.string().max(120).optional(),
      category: z.string().max(80).optional(),
      stockStatus: z.enum(["all", "in_stock", "low_stock", "out_of_stock", "selected"]).default("all"),
      sortBy: z.enum(["name", "sku", "category", "unitPrice", "stockQuantity", "stockStatus", "createdAt"]).default("name"),
      sortDir: z.enum(["asc", "desc"]).default("asc"),
      page: z.number().int().min(1).max(1000).default(1),
      pageSize: z.number().int().min(1).max(200).default(25),
    }),
    outputSchema: z.object({
      products: z.array(z.record(z.string(), z.unknown())),
      totalCount: z.number(),
      page: z.number(),
      pageSize: z.number(),
      totalPages: z.number(),
      isDemo: z.literal(true),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ search, category, stockStatus, sortBy, sortDir, page, pageSize }) => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (category) params.set("category", category);
    params.set("stockStatus", stockStatus);
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    const res = await callDemoStore<{
      products: DemoProductRecord[];
      totalCount: number;
      page: number;
      pageSize: number;
      totalPages: number;
      isDemo: true;
    }>(env, `/products?${params.toString()}`);
    if (!res.ok) {
      return { isError: true, content: [{ type: "text", text: (res.data as { error?: string }).error ?? "Could not load demo products." }] };
    }
    return {
      content: [{
        type: "text",
        text: `[DEMO DATA] Showing ${res.data.products.length} of ${res.data.totalCount} matching product(s) (page ${res.data.page}/${res.data.totalPages}).`,
      }],
      structuredContent: {
        products: res.data.products as unknown as Array<Record<string, unknown>>,
        totalCount: res.data.totalCount,
        page: res.data.page,
        pageSize: res.data.pageSize,
        totalPages: res.data.totalPages,
        isDemo: true as const,
      },
    };
  });

  server.registerTool("demo_get_product", {
    title: "Get Demo Product",
    description: "DEMO: Retrieve full product details, pricing, supplier, and stock status by product ID or SKU.",
    inputSchema: z.strictObject({
      idOrSku: z.string().trim().min(1).max(64),
    }),
    outputSchema: z.object({
      product: z.record(z.string(), z.unknown()),
      isDemo: z.literal(true),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ idOrSku }) => {
    const res = await callDemoStore<{ product?: DemoProductRecord; error?: string }>(env, `/products/${encodeURIComponent(idOrSku)}`);
    if (!res.ok || !res.data.product) {
      return { isError: true, content: [{ type: "text", text: res.data.error ?? "Demo product not found." }] };
    }
    const p = res.data.product;
    return {
      content: [{
        type: "text",
        text: `[DEMO DATA] ${p.name} (${p.sku}) · ${p.category} · Stock: ${p.stockQuantity} (Min ${p.minStockLevel}, ${p.stockStatus}) · Price: $${p.unitPrice.toFixed(2)}`,
      }],
      structuredContent: { product: p as unknown as Record<string, unknown>, isDemo: true as const },
    };
  });

  server.registerTool("demo_create_product", {
    title: "Create Demo Product",
    description: "DEMO: Add a new product to the isolated demo catalog.",
    inputSchema: z.strictObject({
      name: z.string().trim().min(2).max(160),
      sku: z.string().trim().min(3).max(40),
      category: z.string().trim().min(2).max(80).default(DEMO_CATEGORIES[0]),
      description: z.string().trim().min(2).max(500).default("Demo catalog item"),
      unitPrice: z.number().min(0).max(1_000_000),
      costPrice: z.number().min(0).max(1_000_000),
      stockQuantity: z.number().int().min(0).max(1_000_000).default(0),
      minStockLevel: z.number().int().min(0).max(1_000_000).default(5),
      supplier: z.string().trim().min(2).max(160).default("DEMO · Northstar Electronics Co."),
      selectedForStock: z.boolean().default(false),
    }),
    outputSchema: z.object({ product: z.record(z.string(), z.unknown()), isDemo: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (input) => {
    const res = await callDemoStore<{ product?: DemoProductRecord; error?: string }>(env, "/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok || !res.data.product) {
      return { isError: true, content: [{ type: "text", text: res.data.error ?? "Failed to create demo product." }] };
    }
    return {
      content: [{ type: "text", text: `[DEMO DATA] Created product ${res.data.product.sku} (${res.data.product.name}).` }],
      structuredContent: { product: res.data.product as unknown as Record<string, unknown>, isDemo: true as const },
    };
  });

  server.registerTool("demo_update_stock", {
    title: "Update Demo Product Stock",
    description: "DEMO: Set or adjust stock quantity, minimum stock level, or keep-in-stock selection for a demo product.",
    inputSchema: z.strictObject({
      idOrSku: z.string().trim().min(1).max(64),
      stockQuantity: z.number().int().min(0).max(1_000_000).optional(),
      stockDelta: z.number().int().min(-100_000).max(100_000).optional(),
      minStockLevel: z.number().int().min(0).max(1_000_000).optional(),
      selectedForStock: z.boolean().optional(),
    }),
    outputSchema: z.object({ product: z.record(z.string(), z.unknown()), isDemo: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async ({ idOrSku, stockQuantity, stockDelta, minStockLevel, selectedForStock }) => {
    const res = await callDemoStore<{ product?: DemoProductRecord; error?: string }>(
      env,
      `/products/${encodeURIComponent(idOrSku)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stockQuantity, stockDelta, minStockLevel, selectedForStock }),
      },
    );
    if (!res.ok || !res.data.product) {
      return { isError: true, content: [{ type: "text", text: res.data.error ?? "Failed to update demo stock." }] };
    }
    const p = res.data.product;
    return {
      content: [{
        type: "text",
        text: `[DEMO DATA] Updated ${p.sku}: stock=${p.stockQuantity}, min=${p.minStockLevel}, status=${p.stockStatus}, keepInStock=${p.selectedForStock}.`,
      }],
      structuredContent: { product: p as unknown as Record<string, unknown>, isDemo: true as const },
    };
  });

  server.registerTool("demo_delete_product", {
    title: "Delete Demo Product",
    description: "DEMO: Remove a product from the isolated demo catalog. Requires confirm: true.",
    inputSchema: z.strictObject({
      idOrSku: z.string().trim().min(1).max(64),
      confirm: z.boolean().default(false),
    }),
    outputSchema: z.object({ deleted: z.boolean(), id: z.string().optional(), sku: z.string().optional(), isDemo: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: true },
  }, async ({ idOrSku, confirm }) => {
    if (!confirm) {
      return {
        isError: true,
        content: [{ type: "text", text: "Deletion cancelled: pass confirm=true to delete this demo product." }],
      };
    }
    const res = await callDemoStore<{ deleted?: boolean; id?: string; sku?: string; error?: string }>(
      env,
      `/products/${encodeURIComponent(idOrSku)}`,
      { method: "DELETE" },
    );
    if (!res.ok || !res.data.deleted) {
      return { isError: true, content: [{ type: "text", text: res.data.error ?? "Could not delete demo product." }] };
    }
    return {
      content: [{ type: "text", text: `[DEMO DATA] Deleted demo product ${res.data.sku ?? idOrSku}.` }],
      structuredContent: { deleted: true, id: res.data.id, sku: res.data.sku, isDemo: true as const },
    };
  });

  server.registerTool("demo_list_orders", {
    title: "List Demo Orders",
    description: "DEMO: List sample orders from the isolated demo database with optional search and status filter.",
    inputSchema: z.strictObject({
      limit: z.number().int().min(1).max(200).default(50),
      search: z.string().max(100).optional(),
      status: z.enum(["All", "Completed", "Pending", "Draft", "Overdue"]).default("All"),
    }),
    outputSchema: z.object({ rows: z.array(z.record(z.string(), z.unknown())), isDemo: z.literal(true) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ limit, search, status }) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (search) params.set("search", search);
    if (status !== "All") params.set("status", status);
    const res = await callDemoStore<{ rows: DemoOrderRecord[] }>(env, `/orders?${params.toString()}`);
    return {
      content: [{ type: "text", text: `[DEMO DATA] Showing ${res.data.rows.length} demo order(s).` }],
      structuredContent: { rows: res.data.rows as unknown as Array<Record<string, unknown>>, isDemo: true as const },
    };
  });

  server.registerTool("demo_create_order", {
    title: "Create Demo Order",
    description: "DEMO: Create an isolated demo order for a demo customer, calculating total and decrementing demo stock.",
    inputSchema: z.strictObject({
      customerId: z.string().trim().min(1).max(64),
      channel: z.enum(["Direct", "Online", "Partner", "Retail"]).default("Direct"),
      status: z.enum(["Completed", "Pending", "Draft"]).default("Completed"),
      lines: z.array(z.strictObject({
        sku: z.string().trim().min(1).max(64),
        quantity: z.number().int().min(1).max(1000),
      })).min(1).max(20),
    }),
    outputSchema: z.object({ order: z.record(z.string(), z.unknown()), isDemo: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (input) => {
    const res = await callDemoStore<{ order?: DemoOrderRecord; error?: string }>(env, "/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok || !res.data.order) {
      return { isError: true, content: [{ type: "text", text: res.data.error ?? "Failed to create demo order." }] };
    }
    return {
      content: [{
        type: "text",
        text: `[DEMO DATA] Created order ${res.data.order.orderId} for ${res.data.order.customer} ($${res.data.order.total.toFixed(2)}). Demo stock updated.`,
      }],
      structuredContent: { order: res.data.order as unknown as Record<string, unknown>, isDemo: true as const },
    };
  });

  server.registerTool("demo_get_sales_summary", {
    title: "Get Demo Sales Summary",
    description: "DEMO: Get real aggregated sales totals, average order value, and channel totals from the isolated demo store.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({
      orderCount: z.number(),
      totalSales: z.number(),
      avgOrderValue: z.number(),
      currency: z.literal("USD"),
      isDemo: z.literal(true),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    const res = await callDemoStore<DemoOverviewData["salesSummary"]>(env, "/sales-summary");
    return {
      content: [{
        type: "text",
        text: `[DEMO DATA] Sales summary: ${res.data.orderCount} orders, $${res.data.totalSales.toFixed(2)} total (avg $${res.data.avgOrderValue.toFixed(2)}).`,
      }],
      structuredContent: {
        orderCount: res.data.orderCount,
        totalSales: res.data.totalSales,
        avgOrderValue: res.data.avgOrderValue,
        currency: "USD" as const,
        isDemo: true as const,
      },
    };
  });

  server.registerTool("demo_list_customers", {
    title: "List Demo Customers",
    description: "DEMO: List customer accounts from the isolated demo store.",
    inputSchema: z.strictObject({
      search: z.string().max(100).optional(),
      segment: z.enum(["All", "VIP", "Regular", "New"]).default("All"),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    outputSchema: z.object({ customers: z.array(z.record(z.string(), z.unknown())), isDemo: z.literal(true) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ search, segment, limit }) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (search) params.set("search", search);
    if (segment !== "All") params.set("segment", segment);
    const res = await callDemoStore<{ customers: DemoCustomerRecord[] }>(env, `/customers?${params.toString()}`);
    return {
      content: [{ type: "text", text: `[DEMO DATA] Showing ${res.data.customers.length} demo customer(s).` }],
      structuredContent: { customers: res.data.customers as unknown as Array<Record<string, unknown>>, isDemo: true as const },
    };
  });

  server.registerTool("demo_list_suppliers", {
    title: "List Demo Suppliers & Purchase Orders",
    description: "DEMO: List suppliers and purchase order drafts from the isolated demo store.",
    inputSchema: z.strictObject({
      search: z.string().max(100).optional(),
    }),
    outputSchema: z.object({
      suppliers: z.array(z.record(z.string(), z.unknown())),
      purchaseOrders: z.array(z.record(z.string(), z.unknown())),
      isDemo: z.literal(true),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ search }) => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    const res = await callDemoStore<{ suppliers: DemoSupplierRecord[]; purchaseOrders: DemoPurchaseOrderRecord[] }>(
      env,
      `/suppliers?${params.toString()}`,
    );
    return {
      content: [{
        type: "text",
        text: `[DEMO DATA] ${res.data.suppliers.length} suppliers and ${res.data.purchaseOrders.length} purchase order(s).`,
      }],
      structuredContent: {
        suppliers: res.data.suppliers as unknown as Array<Record<string, unknown>>,
        purchaseOrders: res.data.purchaseOrders as unknown as Array<Record<string, unknown>>,
        isDemo: true as const,
      },
    };
  });

  server.registerTool("demo_list_invoices", {
    title: "List Demo Invoices",
    description: "DEMO: List demo invoices and financial totals (paid, pending, overdue) from the isolated demo store.",
    inputSchema: z.strictObject({
      search: z.string().max(100).optional(),
      status: z.enum(["All", "Paid", "Pending", "Overdue"]).default("All"),
    }),
    outputSchema: z.object({
      invoices: z.array(z.record(z.string(), z.unknown())),
      summary: z.record(z.string(), z.unknown()),
      isDemo: z.literal(true),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ search, status }) => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (status !== "All") params.set("status", status);
    const res = await callDemoStore<{ invoices: DemoInvoiceRecord[]; summary: DemoOverviewData["invoicesSummary"] }>(
      env,
      `/invoices?${params.toString()}`,
    );
    return {
      content: [{
        type: "text",
        text: `[DEMO DATA] ${res.data.invoices.length} invoice(s). Paid: $${res.data.summary.paidTotal.toFixed(2)}, Overdue: $${res.data.summary.overdueTotal.toFixed(2)}.`,
      }],
      structuredContent: {
        invoices: res.data.invoices as unknown as Array<Record<string, unknown>>,
        summary: res.data.summary as unknown as Record<string, unknown>,
        isDemo: true as const,
      },
    };
  });

  server.registerTool("show_orders", {
    title: "Show Orders Table",
    description: "DEMO: Show demo company orders in an interactive table widget.",
    inputSchema: z.strictObject({ limit: z.number().int().min(1).max(100).default(20) }),
    outputSchema: z.object({ rows: z.array(z.object({ orderId: z.string(), customer: z.string(), total: z.number(), status: z.string().optional(), date: z.string().optional(), items: z.number().optional() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/orders-table.html" } },
  }, async ({ limit }) => {
    const res = await callDemoStore<{ rows: DemoOrderRecord[] }>(env, `/orders?limit=${limit}`);
    return {
      content: [{ type: "text", text: `[DEMO DATA] Showing ${res.data.rows.length} isolated demo order(s).` }],
      structuredContent: {
        rows: res.data.rows.map((r) => ({
          orderId: r.orderId,
          customer: r.customer,
          total: r.total,
          status: r.status,
          date: r.date,
          items: r.items,
        })),
      },
    };
  });

  server.registerTool("show_sales_chart", {
    title: "Show Sales Chart",
    description: "DEMO: Show demo sales totals in a sales chart widget.",
    inputSchema: z.strictObject({ groupBy: z.enum(["month", "product", "customer"]).default("month") }),
    outputSchema: z.object({ rows: z.array(z.object({ label: z.string(), total: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/sales-chart.html" } },
  }, async ({ groupBy }) => {
    const res = await callDemoStore<DemoOverviewData["salesSummary"]>(env, "/sales-summary");
    const rows = groupBy === "month" ? res.data.byMonth : groupBy === "product" ? res.data.byProduct : res.data.byCustomer;
    return {
      content: [{ type: "text", text: `[DEMO DATA] Showing ${rows.length} ${groupBy} sales total(s).` }],
      structuredContent: { rows },
    };
  });

  server.registerTool("find_products", {
    title: "Find Products",
    description: "DEMO: Search the 160+ demo product catalog by name, SKU, category, or description.",
    inputSchema: z.strictObject({ query: z.string().trim().min(1).max(500) }),
    outputSchema: z.object({
      products: z.array(z.object({
        id: z.string(),
        sku: z.string(),
        name: z.string(),
        category: z.string(),
        stockQuantity: z.number(),
        unitPrice: z.number(),
        stockStatus: z.string(),
        similarity: z.number(),
      })),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ query }) => {
    const res = await callDemoStore<{ products: DemoProductRecord[] }>(
      env,
      `/products?search=${encodeURIComponent(query)}&pageSize=25`,
    );
    const products = res.data.products.map((p, idx) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      stockQuantity: p.stockQuantity,
      unitPrice: p.unitPrice,
      stockStatus: p.stockStatus,
      similarity: Math.max(0.55, Math.round((0.96 - idx * 0.02) * 100) / 100),
    }));
    return {
      content: [{ type: "text", text: `[DEMO DATA] Found ${products.length} matching product(s) for "${query}".` }],
      structuredContent: { products },
    };
  });

  server.registerTool("list_recent_events", {
    title: "List Recent Demo Events",
    description: "DEMO: List recent domain events recorded in the isolated demo store.",
    inputSchema: z.strictObject({ limit: z.number().int().min(1).max(50).default(10) }),
    outputSchema: z.object({ events: z.array(z.record(z.string(), z.unknown())) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ limit }) => {
    const res = await callDemoStore<{ events: DemoEventRecord[] }>(env, `/events?limit=${limit}`);
    return {
      content: [{ type: "text", text: `[DEMO DATA] Showing ${res.data.events.length} recent demo event(s).` }],
      structuredContent: { events: res.data.events as unknown as Array<Record<string, unknown>> },
    };
  });

  server.registerTool("update_company_playbook", {
    title: "Update Demo Playbook",
    description: "DEMO: Update the demo company's sales targets, product terms, and sign-off steps.",
    inputSchema: z.strictObject({
      salesTargets: z.string().trim().max(2000),
      productTerms: z.string().trim().max(2000),
      signOffSteps: z.string().trim().max(2000),
    }),
    outputSchema: z.object({ saved: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async (settings) => {
    await callDemoStore(env, "/playbook", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    return { content: [{ type: "text", text: "[DEMO DATA] Demo company playbook updated." }], structuredContent: { saved: true as const } };
  });

  server.registerTool("submit_draft", {
    title: "Submit Demo Draft Order",
    description: "DEMO: Submit the active user's draft order into the isolated demo store and decrement demo stock.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ submitted: z.literal(true), orderId: z.string(), lineCount: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async () => {
    const allowanceRes = await callUserState(env, stateContext, "/rate-limit", {});
    const allowance = await allowanceRes.json<{ allowed: boolean; retryAfterSeconds: number }>();
    if (!allowance.allowed) {
      return { isError: true, content: [{ type: "text", text: `Rate limit reached. Try again in ${allowance.retryAfterSeconds} seconds.` }] };
    }
    const draftRes = await callUserState(env, stateContext, "/draft/submit", {});
    const draftBody = await draftRes.json<{ submitted?: boolean; draft?: { draftId: string; customerId: string; lines: Array<{ sku: string; quantity: number }> }; error?: string }>();
    if (!draftRes.ok || !draftBody.submitted || !draftBody.draft) {
      return { isError: true, content: [{ type: "text", text: draftBody.error ?? "Could not submit demo draft." }] };
    }
    const created = await callDemoStore<{ order?: DemoOrderRecord; error?: string }>(env, "/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: draftBody.draft.customerId,
        channel: "Direct",
        status: "Completed",
        lines: draftBody.draft.lines,
      }),
    });
    if (!created.ok || !created.data.order) {
      await callUserState(env, stateContext, "/draft/unlock", {});
      return { isError: true, content: [{ type: "text", text: created.data.error ?? "Could not save demo order." }] };
    }
    await callUserState(env, stateContext, "/draft/clear-submitted", { draftId: draftBody.draft.draftId });
    return {
      content: [{ type: "text", text: `[DEMO DATA] Draft submitted as order ${created.data.order.orderId}.` }],
      structuredContent: { submitted: true as const, orderId: created.data.order.orderId, lineCount: draftBody.draft.lines.length },
    };
  });

  server.registerTool("reset_demo_data", {
    title: "Reset Demo Data",
    description: "DEMO: Reset the isolated demo store back to its 160-product seed state. Never affects production.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ reset: z.literal(true), productCount: z.number(), isDemo: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  }, async () => {
    const res = await callDemoStore<{ reset: true; productCount: number }>(env, "/reset", { method: "POST" });
    return {
      content: [{ type: "text", text: `[DEMO DATA] Reset complete. Restored ${res.data.productCount} demo products and initial records.` }],
      structuredContent: { reset: true as const, productCount: res.data.productCount, isDemo: true as const },
    };
  });
}
