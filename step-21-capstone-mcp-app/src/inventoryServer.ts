import { McpServer } from "@modelcontextprotocol/server";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { isCurrentAdmin } from "./membership";
import { createPgInventoryStore, validStockAdjustment } from "./inventory";
import { InventoryDashboardHtml, StockTableHtml, ReorderFormHtml, PurchaseOrderCardHtml } from "./widgetResources";
import { createPgDemoDataStore } from "./demoData";

type InventoryTenant = { orgId: string; userId: string; role: "member" | "admin"; isDemo?: boolean };

export function createInventoryServer(ctx: InventoryTenant, env: Env): McpServer {
  const server = new McpServer({ name: "stockroom-inventory", version: "1.0.0" });
  const store = createPgInventoryStore(env.HYPERDRIVE.connectionString);
  const managerAllowed = async (): Promise<boolean> =>
    ctx.isDemo === true || (ctx.role === "admin" && await isCurrentAdmin(env, ctx.orgId, ctx.userId));

  server.registerTool("list_inventory", {
    title: "List Inventory",
    description: "Show this company's products, current stock, reorder points and supplier names in an interactive stock table.",
    inputSchema: z.strictObject({ limit: z.number().int().min(1).max(100).default(25) }),
    outputSchema: z.object({ items: z.array(z.object({ sku: z.string(), name: z.string(), quantityOnHand: z.number(), reorderPoint: z.number(), supplierName: z.string().nullable() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/stock-table.html" } },
  }, async ({ limit }) => {
    const items = await store.listStock(ctx.orgId, limit);
    return { content: [{ type: "text", text: `Showing ${items.length} inventory item(s) for your company.` }], structuredContent: { items } };
  });
  server.registerTool("list_suppliers", {
    title: "List Suppliers",
    description: "List suppliers belonging to the signed-in company, including purchasing lead times.",
    inputSchema: z.strictObject({ limit: z.number().int().min(1).max(100).default(25) }),
    outputSchema: z.object({ suppliers: z.array(z.object({ supplierId: z.string(), name: z.string(), contactEmail: z.string().nullable(), leadTimeDays: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ limit }) => {
    const suppliers = await store.listSuppliers(ctx.orgId, limit);
    return { content: [{ type: "text", text: `Found ${suppliers.length} supplier(s) for your company.` }], structuredContent: { suppliers } };
  });
  server.registerTool("add_supplier", {
    title: "Add Supplier",
    description: "Managers only: add a supplier contact and lead time to this company's directory.",
    inputSchema: z.strictObject({ name: z.string().trim().min(1).max(160), contactEmail: z.string().email().max(254).nullable(), leadTimeDays: z.number().int().min(0).max(365) }),
    outputSchema: z.object({ supplierId: z.string().uuid(), name: z.string() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async (supplier) => {
    if (!(await managerAllowed())) return { isError: true, content: [{ type: "text", text: "Forbidden: current company manager membership required." }] };
    try {
      const saved = await store.addSupplier(ctx.orgId, supplier);
      return { content: [{ type: "text", text: `Added supplier ${saved.name}.` }], structuredContent: { supplierId: saved.supplierId, name: saved.name } };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Could not add the supplier." }] };
    }
  });
  server.registerTool("add_inventory_product", {
    title: "Add Inventory Product",
    description: "Managers only: add a product SKU linked to a supplier in this company.",
    inputSchema: z.strictObject({ sku: z.string().trim().min(1).max(64), supplierId: z.string().uuid(), name: z.string().trim().min(1).max(160), description: z.string().trim().max(2000).default(""), reorderPoint: z.number().int().min(0).max(1000000), unitCost: z.number().min(0).max(1000000) }),
    outputSchema: z.object({ sku: z.string(), name: z.string() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async (product) => {
    if (!(await managerAllowed())) return { isError: true, content: [{ type: "text", text: "Forbidden: current company manager membership required." }] };
    try {
      const saved = await store.createProduct(ctx.orgId, product);
      return { content: [{ type: "text", text: `Added ${saved.name} (${saved.sku}) to the company catalogue.` }], structuredContent: saved };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Could not add the product." }] };
    }
  });
  server.registerTool("adjust_stock", {
    title: "Adjust Stock",
    description: "Managers only: record a reasoned stock-count correction for one SKU. Negative stock is refused.",
    inputSchema: z.strictObject({ sku: z.string().trim().min(1).max(64), quantityDelta: z.number().int().min(-10000).max(10000), note: z.string().trim().min(3).max(500) }),
    outputSchema: z.object({ sku: z.string(), quantityOnHand: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ sku, quantityDelta, note }) => {
    if (!(await managerAllowed())) return { isError: true, content: [{ type: "text", text: "Forbidden: current company manager membership required." }] };
    if (!validStockAdjustment(quantityDelta)) return { isError: true, content: [{ type: "text", text: "Quantity change must be a non-zero whole number within 10,000 units." }] };
    try {
      const item = await store.adjustStock(ctx.orgId, ctx.userId, sku, quantityDelta, note);
      return { content: [{ type: "text", text: `Recorded stock adjustment for ${item.sku}; ${item.quantityOnHand} unit(s) are now on hand.` }], structuredContent: { sku: item.sku, quantityOnHand: item.quantityOnHand } };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Could not adjust stock." }] };
    }
  });
  server.registerTool("draft_purchase_order", {
    title: "Draft Purchase Order",
    description: "Managers only: draft a supplier purchase order. It is not sent until a separate reviewed action.",
    inputSchema: z.strictObject({ supplierId: z.string().uuid(), lines: z.array(z.object({ sku: z.string().trim().min(1).max(64), quantity: z.number().int().min(1).max(10000) })).min(1).max(50) }),
    outputSchema: z.object({ purchaseOrderId: z.string().uuid(), lineCount: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ supplierId, lines }) => {
    if (!(await managerAllowed())) return { isError: true, content: [{ type: "text", text: "Forbidden: current company manager membership required." }] };
    try {
      const result = await store.createPurchaseOrder(ctx.orgId, ctx.userId, supplierId, lines);
      return { content: [{ type: "text", text: `Draft purchase order created with ${result.lineCount} line(s); it has not been submitted to the supplier.` }], structuredContent: result };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Could not create the draft purchase order." }] };
    }
  });
  server.registerTool("show_inventory_dashboard", {
    title: "Show Inventory Dashboard",
    description: "Open the visual inventory health summary using this company's current stock and reorder thresholds.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({
      summary: z.string(),
      items: z.array(z.object({
        sku: z.string(),
        name: z.string(),
        quantityOnHand: z.number(),
        reorderPoint: z.number(),
        supplierName: z.string().nullable(),
      })),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/inventory-dashboard.html" } },
  }, async () => {
    const items = await store.listStock(ctx.orgId, 100);
    const lowStock = items.filter((item) => item.quantityOnHand <= item.reorderPoint).length;
    const summary = `${items.length} product(s); ${lowStock} at or below reorder point.`;
    return {
      content: [{ type: "text", text: summary }],
      structuredContent: { summary, items },
    };
  });
  server.registerTool("show_reorder_form", {
    title: "Show Reorder Form",
    description: "Open a reorder form to prepare a supplier purchase-order draft for manager review.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ summary: z.string() }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/reorder-form.html" } },
  }, async () => ({ content: [{ type: "text", text: "Reorder form ready. Review quantities before drafting an order." }], structuredContent: { summary: "Prepare, then review a purchase-order draft." } }));
  server.registerTool("show_purchase_order", {
    title: "Show Purchase Order",
    description: "Open a company-scoped purchase-order card to review drafts before supplier submission.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ summary: z.string(), orders: z.array(z.object({ purchaseOrderId: z.string(), supplierName: z.string(), status: z.string(), lineCount: z.number(), createdAt: z.string() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/purchase-order-card.html" } },
  }, async () => {
    const orders = await store.listPurchaseOrders(ctx.orgId, 10);
    return { content: [{ type: "text", text: `Showing ${orders.length} recent purchase-order draft(s). Drafts are not sent automatically.` }], structuredContent: { summary: "Review before supplier submission.", orders } };
  });
  if (ctx.isDemo) {
    const demoStore = createPgDemoDataStore(env.HYPERDRIVE.connectionString);
    server.registerTool("demo_list_orders", {
      title: "List Demo Orders",
      description: "DEMO DATA only: list sample sales orders from the isolated demo database.",
      inputSchema: z.strictObject({ limit: z.number().int().min(1).max(50).default(20) }),
      outputSchema: z.object({ label: z.literal("DEMO DATA"), orders: z.array(z.object({ orderId: z.string(), customerName: z.string(), orderedAt: z.string(), total: z.number() })) }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    }, async ({ limit }) => {
      const orders = await demoStore.listOrders(limit);
      return { content: [{ type: "text", text: `DEMO DATA · Showing ${orders.length} sample order(s) from the isolated demo database.` }], structuredContent: { label: "DEMO DATA", orders } };
    });
    server.registerTool("demo_create_order", {
      title: "Create Demo Order",
      description: "DEMO DATA only: create an order for a sample customer and sample products, calculating prices from persisted records and decrementing matching demo inventory.",
      inputSchema: z.strictObject({
        customerId: z.string().trim().min(1).max(128),
        lines: z.array(z.object({
          productId: z.string().trim().min(1).max(64),
          quantity: z.number().int().min(1).max(100),
        })).min(1).max(20),
      }),
      outputSchema: z.object({ label: z.literal("DEMO DATA"), orderId: z.string(), lineCount: z.number().int(), total: z.number(), currency: z.literal("USD") }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, async ({ customerId, lines }) => {
      try {
        const order = await demoStore.createOrder(customerId, lines);
        return { content: [{ type: "text", text: `DEMO DATA · Created ${order.orderId}; ${order.lineCount} product line(s), total $${order.total.toFixed(2)} USD. Demo inventory was reduced accordingly.` }], structuredContent: { label: "DEMO DATA", ...order, currency: "USD" } };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Could not create the demo order." }] };
      }
    });
    server.registerTool("demo_list_customers", {
      title: "List Demo Customers",
      description: "DEMO DATA only: list sample customers from the isolated demo database.",
      inputSchema: z.strictObject({ limit: z.number().int().min(1).max(50).default(20) }),
      outputSchema: z.object({ label: z.literal("DEMO DATA"), customers: z.array(z.object({ customerId: z.string(), name: z.string(), email: z.string(), city: z.string() })) }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    }, async ({ limit }) => {
      const customers = await demoStore.listCustomers(limit);
      return { content: [{ type: "text", text: `DEMO DATA · Showing ${customers.length} sample customer(s) from the isolated demo database.` }], structuredContent: { label: "DEMO DATA", customers } };
    });
    server.registerTool("demo_get_sales_summary", {
      title: "Get Demo Sales Summary",
      description: "DEMO DATA only: calculate the order count and sales total from persisted sample orders in the isolated demo database.",
      inputSchema: z.strictObject({}),
      outputSchema: z.object({ label: z.literal("DEMO DATA"), orderCount: z.number().int(), totalSales: z.number(), currency: z.literal("USD") }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    }, async () => {
      const summary = await demoStore.getSalesSummary();
      return { content: [{ type: "text", text: "DEMO DATA · Sales totals were calculated from persisted sample orders." }], structuredContent: { label: "DEMO DATA", ...summary } };
    });
    server.registerTool("reset_demo_data", {
      title: "Reset Demo Data",
      description: "DEMO DATA only: restore the sample dataset in the separate demo database. This cannot access the production database.",
      inputSchema: z.strictObject({}),
      outputSchema: z.object({ label: z.literal("DEMO DATA"), reset: z.literal(true) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    }, async () => {
      await demoStore.reset();
      return { content: [{ type: "text", text: "DEMO DATA · The isolated sample dataset has been restored." }], structuredContent: { label: "DEMO DATA", reset: true } };
    });
  }
  server.registerResource("Inventory Dashboard", "ui://stockroom/inventory-dashboard.html", { title: "Inventory Dashboard", mimeType: RESOURCE_MIME_TYPE }, async () => ({ contents: [{ uri: "ui://stockroom/inventory-dashboard.html", mimeType: RESOURCE_MIME_TYPE, text: InventoryDashboardHtml }] }));
  server.registerResource("Stock Table", "ui://stockroom/stock-table.html", { title: "Stock Table", mimeType: RESOURCE_MIME_TYPE }, async () => ({ contents: [{ uri: "ui://stockroom/stock-table.html", mimeType: RESOURCE_MIME_TYPE, text: StockTableHtml }] }));
  server.registerResource("Reorder Form", "ui://stockroom/reorder-form.html", { title: "Reorder Form", mimeType: RESOURCE_MIME_TYPE }, async () => ({ contents: [{ uri: "ui://stockroom/reorder-form.html", mimeType: RESOURCE_MIME_TYPE, text: ReorderFormHtml }] }));
  server.registerResource("Purchase Order Card", "ui://stockroom/purchase-order-card.html", { title: "Purchase Order Card", mimeType: RESOURCE_MIME_TYPE }, async () => ({ contents: [{ uri: "ui://stockroom/purchase-order-card.html", mimeType: RESOURCE_MIME_TYPE, text: PurchaseOrderCardHtml }] }));
  return server;
}
