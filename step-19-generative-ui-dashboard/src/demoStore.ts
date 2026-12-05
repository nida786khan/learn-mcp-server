import { DurableObject } from "cloudflare:workers";
import {
  computeStockStatus,
  DEMO_CATEGORIES,
  DEMO_CUSTOMERS,
  DEMO_INVOICES,
  DEMO_ORDERS,
  DEMO_PURCHASE_ORDERS,
  DEMO_SUPPLIERS,
  SEED_PRODUCTS,
  type DemoCustomerRecord,
  type DemoInvoiceRecord,
  type DemoOrderRecord,
  type DemoProductRecord,
  type DemoPurchaseOrderRecord,
  type DemoSupplierRecord,
} from "./demoCatalog";
import { DEMO_ORG_ID, DEMO_SESSION_TTL_SECONDS, DEMO_USER_ID } from "./demoAuth";

export type DemoPlaybook = {
  salesTargets: string;
  productTerms: string;
  signOffSteps: string;
};

export type DemoEventRecord = {
  eventId: string;
  orgId: string;
  userId: string;
  requestId: string;
  occurredAt: string;
  type: "order.created" | "sales.threshold_reached";
  payload: Record<string, unknown>;
};

export type DemoOverviewData = {
  productsSummary: {
    totalProducts: number;
    inStockCount: number;
    lowStockCount: number;
    outOfStockCount: number;
    selectedCount: number;
    totalUnits: number;
    totalInventoryValue: number;
    totalCostValue: number;
  };
  salesSummary: {
    totalSales: number;
    orderCount: number;
    avgOrderValue: number;
    byMonth: Array<{ label: string; total: number }>;
    byProduct: Array<{ label: string; total: number }>;
    byCustomer: Array<{ label: string; total: number }>;
    byChannel: Array<{ label: string; total: number; count: number }>;
  };
  invoicesSummary: {
    outstandingTotal: number;
    paidTotal: number;
    overdueTotal: number;
    totalInvoiced: number;
    paidCount: number;
    pendingCount: number;
    overdueCount: number;
  };
  customerCount: number;
  supplierCount: number;
  openPoCount: number;
};

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export class DemoStore extends DurableObject<Env> {
  private initialized = false;

  private ensureSchemaAndSeed(): void {
    if (this.initialized) return;
    const sql = this.ctx.storage.sql;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS demo_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS demo_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS demo_products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sku TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        unit_price REAL NOT NULL,
        cost_price REAL NOT NULL,
        stock_quantity INTEGER NOT NULL,
        min_stock_level INTEGER NOT NULL,
        supplier TEXT NOT NULL,
        selected_for_stock INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS demo_customers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL,
        city TEXT NOT NULL,
        segment TEXT NOT NULL,
        orders_count INTEGER NOT NULL DEFAULT 0,
        total_spent REAL NOT NULL DEFAULT 0,
        last_order_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS demo_suppliers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        contact TEXT NOT NULL,
        email TEXT NOT NULL,
        category TEXT NOT NULL,
        rating REAL NOT NULL,
        status TEXT NOT NULL,
        lead_time_days INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS demo_orders (
        order_id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        status TEXT NOT NULL,
        channel TEXT NOT NULL,
        total REAL NOT NULL,
        ordered_at TEXT NOT NULL,
        items_count INTEGER NOT NULL,
        notes TEXT
      );
      CREATE TABLE IF NOT EXISTS demo_purchase_orders (
        id TEXT PRIMARY KEY,
        po_number TEXT NOT NULL UNIQUE,
        supplier_id TEXT NOT NULL,
        supplier_name TEXT NOT NULL,
        sku TEXT NOT NULL,
        product_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_cost REAL NOT NULL,
        total_cost REAL NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS demo_invoices (
        id TEXT PRIMARY KEY,
        invoice_number TEXT NOT NULL UNIQUE,
        order_id TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        status TEXT NOT NULL,
        amount REAL NOT NULL,
        date TEXT NOT NULL,
        due_date TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS demo_events (
        event_id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        request_id TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS demo_playbook (
        org_id TEXT PRIMARY KEY,
        sales_targets TEXT NOT NULL,
        product_terms TEXT NOT NULL,
        sign_off_steps TEXT NOT NULL
      );
    `);

    const seededRow = sql.exec("SELECT value FROM demo_meta WHERE key = 'seeded_v1'").toArray()[0];
    if (!seededRow) {
      this.ctx.storage.transactionSync(() => {
        this.seedAllData();
      });
    }
    this.initialized = true;
  }

  private seedAllData(): void {
    const sql = this.ctx.storage.sql;
    for (const s of DEMO_SUPPLIERS) {
      sql.exec(
        `INSERT OR REPLACE INTO demo_suppliers (id, name, contact, email, category, rating, status, lead_time_days)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        s.id, s.name, s.contact, s.email, s.category, s.rating, s.status, s.leadTimeDays,
      );
    }
    for (const c of DEMO_CUSTOMERS) {
      sql.exec(
        `INSERT OR REPLACE INTO demo_customers (id, name, email, phone, city, segment, orders_count, total_spent, last_order_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        c.id, c.name, c.email, c.phone, c.city, c.segment, c.ordersCount, c.totalSpent, c.lastOrderAt,
      );
    }
    for (const p of SEED_PRODUCTS) {
      sql.exec(
        `INSERT OR REPLACE INTO demo_products
         (id, name, sku, category, description, unit_price, cost_price, stock_quantity, min_stock_level, supplier, selected_for_stock, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.id, p.name, p.sku, p.category, p.description, p.unitPrice, p.costPrice, p.stockQuantity, p.minStockLevel, p.supplier, p.selectedForStock ? 1 : 0, p.createdAt,
      );
    }
    for (const o of DEMO_ORDERS) {
      sql.exec(
        `INSERT OR REPLACE INTO demo_orders (order_id, customer_id, customer_name, status, channel, total, ordered_at, items_count, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        o.orderId, o.customerId, o.customer, o.status, o.channel, o.total, o.date, o.items, o.notes ?? null,
      );
    }
    for (const po of DEMO_PURCHASE_ORDERS) {
      sql.exec(
        `INSERT OR REPLACE INTO demo_purchase_orders
         (id, po_number, supplier_id, supplier_name, sku, product_name, quantity, unit_cost, total_cost, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        po.id, po.poNumber, po.supplierId, po.supplierName, po.sku, po.productName, po.quantity, po.unitCost, po.totalCost, po.status, po.createdAt,
      );
    }
    for (const inv of DEMO_INVOICES) {
      sql.exec(
        `INSERT OR REPLACE INTO demo_invoices (id, invoice_number, order_id, customer_name, status, amount, date, due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        inv.id, inv.invoiceNumber, inv.orderId, inv.customer, inv.status, inv.amount, inv.date, inv.dueDate,
      );
    }
    sql.exec(
      `INSERT OR REPLACE INTO demo_playbook (org_id, sales_targets, product_terms, sign_off_steps)
       VALUES (?, ?, ?, ?)`,
      DEMO_ORG_ID,
      "Target $30,000 monthly wholesale revenue across 16 categories with >= 92% in-stock rate.",
      "Standard Net-15 wholesale terms; 15% new customer introductory cap; bulk tiered pricing on 10+ units.",
      "Verify inventory availability, confirm credit standing for Net-15 orders above $2,500, log fulfillment event.",
    );
    sql.exec(
      `INSERT OR REPLACE INTO demo_events (event_id, org_id, user_id, request_id, occurred_at, event_type, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      "00000000-0000-4000-8000-000000000901",
      DEMO_ORG_ID,
      DEMO_USER_ID,
      "00000000-0000-4000-8000-000000000902",
      "2026-12-03T10:15:00.000Z",
      "order.created",
      JSON.stringify({ orderId: "DEMO-ORD-1016", customerId: "demo-cust-11", total: 2697, currency: "USD" }),
    );
    sql.exec("INSERT OR REPLACE INTO demo_meta (key, value) VALUES ('seeded_v1', 'true')");
  }

  private mapProductRow(row: Record<string, unknown>): DemoProductRecord {
    const stockQuantity = Number(row.stock_quantity);
    const minStockLevel = Number(row.min_stock_level);
    return {
      id: String(row.id),
      name: String(row.name),
      sku: String(row.sku),
      category: String(row.category),
      description: String(row.description),
      unitPrice: Number(row.unit_price),
      costPrice: Number(row.cost_price),
      stockQuantity,
      minStockLevel,
      supplier: String(row.supplier),
      stockStatus: computeStockStatus(stockQuantity, minStockLevel),
      selectedForStock: Number(row.selected_for_stock) === 1,
      createdAt: String(row.created_at),
      isDemo: true,
    };
  }

  private getAllProducts(): DemoProductRecord[] {
    return this.ctx.storage.sql
      .exec("SELECT * FROM demo_products ORDER BY id ASC")
      .toArray()
      .map((row) => this.mapProductRow(row));
  }

  private computeProductsSummary(allProducts: DemoProductRecord[]) {
    let inStockCount = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let selectedCount = 0;
    let totalUnits = 0;
    let totalInventoryValue = 0;
    let totalCostValue = 0;
    for (const p of allProducts) {
      if (p.stockStatus === "in_stock") inStockCount++;
      else if (p.stockStatus === "low_stock") lowStockCount++;
      else outOfStockCount++;
      if (p.selectedForStock) selectedCount++;
      totalUnits += p.stockQuantity;
      totalInventoryValue += p.stockQuantity * p.unitPrice;
      totalCostValue += p.stockQuantity * p.costPrice;
    }
    return {
      totalProducts: allProducts.length,
      inStockCount,
      lowStockCount,
      outOfStockCount,
      selectedCount,
      totalUnits,
      totalInventoryValue: Math.round(totalInventoryValue * 100) / 100,
      totalCostValue: Math.round(totalCostValue * 100) / 100,
    };
  }

  private getOrders(search = "", status = "", limit = 100): DemoOrderRecord[] {
    const rows = this.ctx.storage.sql
      .exec("SELECT * FROM demo_orders ORDER BY ordered_at DESC, order_id DESC")
      .toArray();
    const q = search.trim().toLowerCase();
    const statusFilter = status.trim().toLowerCase();
    const mapped: DemoOrderRecord[] = rows.map((r) => ({
      orderId: String(r.order_id),
      customerId: String(r.customer_id),
      customer: String(r.customer_name),
      status: String(r.status) as DemoOrderRecord["status"],
      channel: String(r.channel) as DemoOrderRecord["channel"],
      total: Number(r.total),
      date: String(r.ordered_at),
      items: Number(r.items_count),
      notes: r.notes ? String(r.notes) : undefined,
      isDemo: true,
    }));
    return mapped
      .filter((o) => {
        if (statusFilter && statusFilter !== "all" && statusFilter !== "all statuses" && o.status.toLowerCase() !== statusFilter) {
          return false;
        }
        if (q && !`${o.orderId} ${o.customer} ${o.channel} ${o.status}`.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .slice(0, Math.max(1, Math.min(limit, 500)));
  }

  private getSalesSummary() {
    const orders = this.getOrders("", "", 500);
    const monthMap = new Map<string, number>();
    const channelMap = new Map<string, { total: number; count: number }>();
    const customerMap = new Map<string, number>();
    let totalSales = 0;

    for (const o of orders) {
      totalSales += o.total;
      const month = o.date.slice(0, 7);
      monthMap.set(month, Math.round(((monthMap.get(month) ?? 0) + o.total) * 100) / 100);
      const ch = channelMap.get(o.channel) ?? { total: 0, count: 0 };
      ch.total = Math.round((ch.total + o.total) * 100) / 100;
      ch.count += 1;
      channelMap.set(o.channel, ch);
      customerMap.set(o.customer, Math.round(((customerMap.get(o.customer) ?? 0) + o.total) * 100) / 100);
    }

    const byMonth = [...monthMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, total]) => ({ label, total }));

    const byCustomer = [...customerMap.entries()]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([label, total]) => ({ label, total }));

    const products = this.getAllProducts();
    const byProduct = products
      .map((p) => ({ label: p.name, total: Math.round(p.unitPrice * Math.max(1, Math.min(20, p.minStockLevel)) * 100) / 100 }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);

    const byChannel = (["Direct", "Online", "Partner", "Retail"] as const).map((ch) => ({
      label: ch,
      total: channelMap.get(ch)?.total ?? 0,
      count: channelMap.get(ch)?.count ?? 0,
    }));

    return {
      totalSales: Math.round(totalSales * 100) / 100,
      orderCount: orders.length,
      avgOrderValue: orders.length ? Math.round((totalSales / orders.length) * 100) / 100 : 0,
      byMonth,
      byProduct,
      byCustomer,
      byChannel,
    };
  }

  private getCustomers(search = "", segment = "", limit = 200): DemoCustomerRecord[] {
    const rows = this.ctx.storage.sql.exec("SELECT * FROM demo_customers ORDER BY total_spent DESC").toArray();
    const q = search.trim().toLowerCase();
    const seg = segment.trim().toLowerCase();
    return rows
      .map((r) => ({
        id: String(r.id),
        name: String(r.name),
        email: String(r.email),
        phone: String(r.phone),
        city: String(r.city),
        segment: String(r.segment) as DemoCustomerRecord["segment"],
        ordersCount: Number(r.orders_count),
        totalSpent: Number(r.total_spent),
        lastOrderAt: String(r.last_order_at),
        isDemo: true as const,
      }))
      .filter((c) => {
        if (seg && seg !== "all" && seg !== "all segments" && c.segment.toLowerCase() !== seg) return false;
        if (q && !`${c.name} ${c.email} ${c.city} ${c.segment}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, Math.max(1, Math.min(limit, 500)));
  }

  private getSuppliers(search = "", category = ""): DemoSupplierRecord[] {
    const rows = this.ctx.storage.sql.exec("SELECT * FROM demo_suppliers ORDER BY name ASC").toArray();
    const q = search.trim().toLowerCase();
    const cat = category.trim().toLowerCase();
    return rows
      .map((r) => ({
        id: String(r.id),
        name: String(r.name),
        contact: String(r.contact),
        email: String(r.email),
        category: String(r.category),
        rating: Number(r.rating),
        status: String(r.status) as DemoSupplierRecord["status"],
        leadTimeDays: Number(r.lead_time_days),
        isDemo: true as const,
      }))
      .filter((s) => {
        if (cat && cat !== "all" && s.category.toLowerCase() !== cat) return false;
        if (q && !`${s.name} ${s.contact} ${s.email} ${s.category}`.toLowerCase().includes(q)) return false;
        return true;
      });
  }

  private getPurchaseOrders(): DemoPurchaseOrderRecord[] {
    return this.ctx.storage.sql
      .exec("SELECT * FROM demo_purchase_orders ORDER BY created_at DESC, po_number DESC")
      .toArray()
      .map((r) => ({
        id: String(r.id),
        poNumber: String(r.po_number),
        supplierId: String(r.supplier_id),
        supplierName: String(r.supplier_name),
        sku: String(r.sku),
        productName: String(r.product_name),
        quantity: Number(r.quantity),
        unitCost: Number(r.unit_cost),
        totalCost: Number(r.total_cost),
        status: String(r.status) as DemoPurchaseOrderRecord["status"],
        createdAt: String(r.created_at),
        isDemo: true as const,
      }));
  }

  private getInvoices(search = "", status = ""): { invoices: DemoInvoiceRecord[]; summary: DemoOverviewData["invoicesSummary"] } {
    const rows = this.ctx.storage.sql.exec("SELECT * FROM demo_invoices ORDER BY date DESC, invoice_number DESC").toArray();
    const all: DemoInvoiceRecord[] = rows.map((r) => ({
      id: String(r.id),
      invoiceNumber: String(r.invoice_number),
      orderId: String(r.order_id),
      customer: String(r.customer_name),
      status: String(r.status) as DemoInvoiceRecord["status"],
      amount: Number(r.amount),
      date: String(r.date),
      dueDate: String(r.due_date),
      isDemo: true as const,
    }));

    let outstandingTotal = 0;
    let paidTotal = 0;
    let overdueTotal = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let overdueCount = 0;
    for (const inv of all) {
      if (inv.status === "Paid") {
        paidTotal += inv.amount;
        paidCount++;
      } else if (inv.status === "Overdue") {
        overdueTotal += inv.amount;
        outstandingTotal += inv.amount;
        overdueCount++;
      } else {
        outstandingTotal += inv.amount;
        pendingCount++;
      }
    }

    const q = search.trim().toLowerCase();
    const st = status.trim().toLowerCase();
    const filtered = all.filter((inv) => {
      if (st && st !== "all" && st !== "all statuses" && inv.status.toLowerCase() !== st) return false;
      if (q && !`${inv.invoiceNumber} ${inv.orderId} ${inv.customer} ${inv.status}`.toLowerCase().includes(q)) return false;
      return true;
    });

    return {
      invoices: filtered,
      summary: {
        outstandingTotal: Math.round(outstandingTotal * 100) / 100,
        paidTotal: Math.round(paidTotal * 100) / 100,
        overdueTotal: Math.round(overdueTotal * 100) / 100,
        totalInvoiced: Math.round((outstandingTotal + paidTotal) * 100) / 100,
        paidCount,
        pendingCount,
        overdueCount,
      },
    };
  }

  private recordEvent(type: DemoEventRecord["type"], payload: Record<string, unknown>): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO demo_events (event_id, org_id, user_id, request_id, occurred_at, event_type, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      DEMO_ORG_ID,
      DEMO_USER_ID,
      crypto.randomUUID(),
      new Date().toISOString(),
      type,
      JSON.stringify(payload),
    );
  }

  async fetch(request: Request): Promise<Response> {
    this.ensureSchemaAndSeed();
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // 1. Opaque demo session storage (fallback when DEMO_SESSION_SECRET isn't configured)
      if (path === "/session" && request.method === "POST") {
        const rawBytes = crypto.getRandomValues(new Uint8Array(32));
        const token = `opaque.${Array.from(rawBytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
        const hash = await sha256Hex(token);
        const expiresAt = Date.now() + DEMO_SESSION_TTL_SECONDS * 1000;
        this.ctx.storage.sql.exec("DELETE FROM demo_sessions WHERE expires_at <= ?", Date.now());
        this.ctx.storage.sql.exec(
          "INSERT INTO demo_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
          hash,
          crypto.randomUUID(),
          expiresAt,
        );
        return Response.json({ token });
      }
      if (path === "/session/verify" && request.method === "POST") {
        const { token } = await request.json<{ token: string }>();
        if (!token) return Response.json({ valid: false }, { status: 401 });
        const hash = await sha256Hex(token);
        const row = this.ctx.storage.sql
          .exec("SELECT user_id, expires_at FROM demo_sessions WHERE token_hash = ?", hash)
          .toArray()[0];
        if (!row || Number(row.expires_at) <= Date.now()) {
          if (row) this.ctx.storage.sql.exec("DELETE FROM demo_sessions WHERE token_hash = ?", hash);
          return Response.json({ valid: false }, { status: 401 });
        }
        return Response.json({ valid: true, userId: String(row.user_id), orgId: DEMO_ORG_ID });
      }
      if (path === "/session/revoke" && request.method === "POST") {
        const { token } = await request.json<{ token: string }>();
        if (token) {
          const hash = await sha256Hex(token);
          this.ctx.storage.sql.exec("DELETE FROM demo_sessions WHERE token_hash = ?", hash);
        }
        return Response.json({ revoked: true });
      }

      // 2. Overview
      if (path === "/overview" && request.method === "GET") {
        const allProducts = this.getAllProducts();
        const productsSummary = this.computeProductsSummary(allProducts);
        const salesSummary = this.getSalesSummary();
        const invoicesSummary = this.getInvoices().summary;
        const customers = this.getCustomers("", "", 500);
        const suppliers = this.getSuppliers();
        const pos = this.getPurchaseOrders();
        const openPoCount = pos.filter((po) => po.status !== "Received").length;
        const overview: DemoOverviewData = {
          productsSummary,
          salesSummary,
          invoicesSummary,
          customerCount: customers.length,
          supplierCount: suppliers.length,
          openPoCount,
        };
        return Response.json(overview);
      }

      // 3. Products Catalogue (Search across ALL items, Filter, Sort, Paginate)
      if (path === "/products" && request.method === "GET") {
        const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
        const category = (url.searchParams.get("category") ?? "").trim();
        const stockStatus = (url.searchParams.get("stockStatus") ?? "").trim();
        const selectedOnly = url.searchParams.get("selectedOnly") === "true";
        const sortBy = url.searchParams.get("sortBy") ?? "name";
        const sortDir = url.searchParams.get("sortDir") === "desc" ? -1 : 1;
        const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
        const pageSize = Math.max(1, Math.min(500, Number(url.searchParams.get("pageSize") ?? "25") || 25));

        const allProducts = this.getAllProducts();
        const summary = this.computeProductsSummary(allProducts);
        const categoriesSet = new Set<string>(DEMO_CATEGORIES);
        for (const p of allProducts) categoriesSet.add(p.category);
        const categories = [...categoriesSet];

        const filtered = allProducts.filter((p) => {
          if (category && category !== "all" && category !== "All Categories" && p.category !== category) return false;
          if (stockStatus && stockStatus !== "all") {
            if (stockStatus === "selected") {
              if (!p.selectedForStock) return false;
            } else if (p.stockStatus !== stockStatus) {
              return false;
            }
          }
          if (selectedOnly && !p.selectedForStock) return false;
          if (search) {
            const haystack = `${p.name} ${p.sku} ${p.category} ${p.supplier} ${p.description}`.toLowerCase();
            if (!haystack.includes(search)) return false;
          }
          return true;
        });

        filtered.sort((a, b) => {
          let cmp = 0;
          switch (sortBy) {
            case "sku": cmp = a.sku.localeCompare(b.sku); break;
            case "category": cmp = a.category.localeCompare(b.category); break;
            case "unitPrice": cmp = a.unitPrice - b.unitPrice; break;
            case "stockQuantity": cmp = a.stockQuantity - b.stockQuantity; break;
            case "stockStatus": cmp = a.stockStatus.localeCompare(b.stockStatus); break;
            case "createdAt": cmp = a.createdAt.localeCompare(b.createdAt); break;
            default: cmp = a.name.localeCompare(b.name); break;
          }
          return cmp * sortDir;
        });

        const totalCount = filtered.length;
        const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
        const safePage = Math.min(page, totalPages);
        const start = (safePage - 1) * pageSize;
        const products = filtered.slice(start, start + pageSize);

        return Response.json({
          products,
          totalCount,
          page: safePage,
          pageSize,
          totalPages,
          categories,
          summary,
          isDemo: true,
        });
      }

      if (path === "/products/bulk-select" && request.method === "POST") {
        const body = await request.json<{ ids: string[]; selectedForStock: boolean }>();
        if (!Array.isArray(body.ids) || typeof body.selectedForStock !== "boolean") {
          return Response.json({ error: "Invalid bulk selection payload." }, { status: 400 });
        }
        const val = body.selectedForStock ? 1 : 0;
        let updated = 0;
        this.ctx.storage.transactionSync(() => {
          for (const id of body.ids.slice(0, 500)) {
            const res = this.ctx.storage.sql.exec("UPDATE demo_products SET selected_for_stock = ? WHERE id = ?", val, id);
            updated += res.rowsWritten;
          }
        });
        return Response.json({ updated, selectedForStock: body.selectedForStock, isDemo: true });
      }

      if (path === "/products" && request.method === "POST") {
        const body = await request.json<{
          name: string;
          sku: string;
          category: string;
          description: string;
          unitPrice: number;
          costPrice: number;
          stockQuantity: number;
          minStockLevel: number;
          supplier: string;
          selectedForStock?: boolean;
        }>();
        const sku = body.sku.trim().toUpperCase();
        const existing = this.ctx.storage.sql.exec("SELECT id FROM demo_products WHERE UPPER(sku) = ?", sku).toArray()[0];
        if (existing) {
          return Response.json({ error: `A demo product with SKU "${sku}" already exists.` }, { status: 409 });
        }
        const id = `demo-prod-${crypto.randomUUID().slice(0, 8)}`;
        const createdAt = new Date().toISOString().slice(0, 10);
        this.ctx.storage.sql.exec(
          `INSERT INTO demo_products
           (id, name, sku, category, description, unit_price, cost_price, stock_quantity, min_stock_level, supplier, selected_for_stock, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          body.name.trim(),
          sku,
          body.category.trim(),
          body.description.trim(),
          body.unitPrice,
          body.costPrice,
          body.stockQuantity,
          body.minStockLevel,
          body.supplier.trim(),
          body.selectedForStock ? 1 : 0,
          createdAt,
        );
        const created = this.ctx.storage.sql.exec("SELECT * FROM demo_products WHERE id = ?", id).one();
        return Response.json({ product: this.mapProductRow(created), isDemo: true }, { status: 201 });
      }

      if (path.startsWith("/products/")) {
        const key = decodeURIComponent(path.slice("/products/".length));
        const existingRow = this.ctx.storage.sql
          .exec("SELECT * FROM demo_products WHERE id = ? OR UPPER(sku) = UPPER(?)", key, key)
          .toArray()[0];
        if (!existingRow) {
          return Response.json({ error: `Demo product "${key}" was not found.` }, { status: 404 });
        }
        const existing = this.mapProductRow(existingRow);

        if (request.method === "GET") {
          return Response.json({ product: existing, isDemo: true });
        }

        if (request.method === "PATCH") {
          const patch = await request.json<Partial<{
            name: string;
            sku: string;
            category: string;
            description: string;
            unitPrice: number;
            costPrice: number;
            stockQuantity: number;
            stockDelta: number;
            minStockLevel: number;
            supplier: string;
            selectedForStock: boolean;
          }>>();

          const nextSku = patch.sku !== undefined ? patch.sku.trim().toUpperCase() : existing.sku;
          if (nextSku !== existing.sku) {
            const dup = this.ctx.storage.sql
              .exec("SELECT id FROM demo_products WHERE UPPER(sku) = ? AND id != ?", nextSku, existing.id)
              .toArray()[0];
            if (dup) return Response.json({ error: `SKU "${nextSku}" is already assigned to another product.` }, { status: 409 });
          }

          let nextStock = existing.stockQuantity;
          if (typeof patch.stockQuantity === "number") {
            nextStock = patch.stockQuantity;
          } else if (typeof patch.stockDelta === "number") {
            nextStock = existing.stockQuantity + patch.stockDelta;
          }
          if (!Number.isInteger(nextStock) || nextStock < 0) {
            return Response.json({ error: "Stock quantity cannot be negative and must be a whole number." }, { status: 400 });
          }

          const nextMin = typeof patch.minStockLevel === "number" ? patch.minStockLevel : existing.minStockLevel;
          if (!Number.isInteger(nextMin) || nextMin < 0) {
            return Response.json({ error: "Minimum stock level must be a non-negative whole number." }, { status: 400 });
          }

          const nextUnitPrice = typeof patch.unitPrice === "number" ? patch.unitPrice : existing.unitPrice;
          const nextCostPrice = typeof patch.costPrice === "number" ? patch.costPrice : existing.costPrice;
          const nextSelected = typeof patch.selectedForStock === "boolean" ? (patch.selectedForStock ? 1 : 0) : (existing.selectedForStock ? 1 : 0);

          this.ctx.storage.sql.exec(
            `UPDATE demo_products
             SET name = ?, sku = ?, category = ?, description = ?, unit_price = ?, cost_price = ?,
                 stock_quantity = ?, min_stock_level = ?, supplier = ?, selected_for_stock = ?
             WHERE id = ?`,
            patch.name?.trim() || existing.name,
            nextSku,
            patch.category?.trim() || existing.category,
            patch.description?.trim() || existing.description,
            nextUnitPrice,
            nextCostPrice,
            nextStock,
            nextMin,
            patch.supplier?.trim() || existing.supplier,
            nextSelected,
            existing.id,
          );
          const updatedRow = this.ctx.storage.sql.exec("SELECT * FROM demo_products WHERE id = ?", existing.id).one();
          return Response.json({ product: this.mapProductRow(updatedRow), isDemo: true });
        }

        if (request.method === "DELETE") {
          this.ctx.storage.sql.exec("DELETE FROM demo_products WHERE id = ?", existing.id);
          return Response.json({ deleted: true, id: existing.id, sku: existing.sku, isDemo: true });
        }
      }

      // 4. Orders & Sales
      if (path === "/orders" && request.method === "GET") {
        const search = url.searchParams.get("search") ?? "";
        const status = url.searchParams.get("status") ?? "";
        const limit = Number(url.searchParams.get("limit") ?? "100") || 100;
        return Response.json({ rows: this.getOrders(search, status, limit), isDemo: true });
      }

      if (path === "/orders" && request.method === "POST") {
        const body = await request.json<{
          customerId: string;
          channel?: DemoOrderRecord["channel"];
          status?: DemoOrderRecord["status"];
          lines: Array<{ sku: string; quantity: number }>;
          notes?: string;
        }>();
        if (!body.customerId || !Array.isArray(body.lines) || body.lines.length === 0) {
          return Response.json({ error: "Select a customer and at least one product line." }, { status: 400 });
        }
        const result = this.ctx.storage.transactionSync(() => {
          const cust = this.ctx.storage.sql
            .exec("SELECT id, name FROM demo_customers WHERE id = ?", body.customerId)
            .toArray()[0];
          if (!cust) return { error: "Selected demo customer was not found.", status: 404 as const };

          let total = 0;
          let itemsCount = 0;
          const consolidated = new Map<string, number>();
          for (const line of body.lines) {
            if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000) {
              return { error: "Each line quantity must be an integer between 1 and 1000.", status: 400 as const };
            }
            consolidated.set(line.sku, (consolidated.get(line.sku) ?? 0) + line.quantity);
          }

          for (const [sku, qty] of consolidated.entries()) {
            const prod = this.ctx.storage.sql
              .exec("SELECT id, name, unit_price, stock_quantity FROM demo_products WHERE sku = ? OR id = ?", sku, sku)
              .toArray()[0];
            if (!prod) return { error: `Product "${sku}" does not exist in demo inventory.`, status: 404 as const };
            const currentStock = Number(prod.stock_quantity);
            if (currentStock < qty) {
              return { error: `Insufficient demo stock for ${String(prod.name)} (requested ${qty}, available ${currentStock}).`, status: 409 as const };
            }
            total += Number(prod.unit_price) * qty;
            itemsCount += qty;
          }

          for (const [sku, qty] of consolidated.entries()) {
            this.ctx.storage.sql.exec(
              "UPDATE demo_products SET stock_quantity = stock_quantity - ? WHERE sku = ? OR id = ?",
              qty, sku, sku,
            );
          }

          const orderId = `DEMO-ORD-${Date.now().toString().slice(-6)}`;
          const today = new Date().toISOString().slice(0, 10);
          const channel = body.channel ?? "Direct";
          const status = body.status ?? "Completed";
          const roundedTotal = Math.round(total * 100) / 100;

          this.ctx.storage.sql.exec(
            `INSERT INTO demo_orders (order_id, customer_id, customer_name, status, channel, total, ordered_at, items_count, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            orderId,
            String(cust.id),
            String(cust.name),
            status,
            channel,
            roundedTotal,
            today,
            itemsCount,
            body.notes ?? null,
          );
          this.ctx.storage.sql.exec(
            "UPDATE demo_customers SET orders_count = orders_count + 1, total_spent = total_spent + ?, last_order_at = ? WHERE id = ?",
            roundedTotal, today, String(cust.id),
          );
          if (status !== "Draft") {
            const invNum = `DEMO-INV-${Date.now().toString().slice(-6)}`;
            const dueDate = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
            this.ctx.storage.sql.exec(
              `INSERT INTO demo_invoices (id, invoice_number, order_id, customer_name, status, amount, date, due_date)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              `inv-${crypto.randomUUID().slice(0, 8)}`,
              invNum,
              orderId,
              String(cust.name),
              status === "Completed" ? "Paid" : status === "Overdue" ? "Overdue" : "Pending",
              roundedTotal,
              today,
              dueDate,
            );
          }
          this.recordEvent("order.created", {
            orderId,
            customerId: String(cust.id),
            total: roundedTotal,
            currency: "USD",
          });
          return {
            order: {
              orderId,
              customerId: String(cust.id),
              customer: String(cust.name),
              status,
              channel,
              total: roundedTotal,
              date: today,
              items: itemsCount,
              isDemo: true,
            },
          };
        });

        if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
        return Response.json({ ...result, isDemo: true }, { status: 201 });
      }

      if (path === "/sales-summary" && request.method === "GET") {
        return Response.json({ ...this.getSalesSummary(), isDemo: true });
      }

      // 5. Customers
      if (path === "/customers" && request.method === "GET") {
        const search = url.searchParams.get("search") ?? "";
        const segment = url.searchParams.get("segment") ?? "";
        const limit = Number(url.searchParams.get("limit") ?? "200") || 200;
        return Response.json({ customers: this.getCustomers(search, segment, limit), isDemo: true });
      }

      if (path === "/customers" && request.method === "POST") {
        const body = await request.json<{ name: string; email: string; phone?: string; city: string; segment?: "VIP" | "Regular" | "New" }>();
        const email = body.email.trim().toLowerCase();
        const existing = this.ctx.storage.sql.exec("SELECT id FROM demo_customers WHERE LOWER(email) = ?", email).toArray()[0];
        if (existing) {
          return Response.json({ error: `A demo customer with email "${email}" already exists.` }, { status: 409 });
        }
        const id = `demo-cust-${crypto.randomUUID().slice(0, 8)}`;
        const today = new Date().toISOString().slice(0, 10);
        const name = body.name.trim().startsWith("DEMO") ? body.name.trim() : `DEMO · ${body.name.trim()}`;
        const segment = body.segment ?? "New";
        this.ctx.storage.sql.exec(
          `INSERT INTO demo_customers (id, name, email, phone, city, segment, orders_count, total_spent, last_order_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`,
          id, name, email, body.phone?.trim() || "+1-555-0100", body.city.trim(), segment, today,
        );
        return Response.json({
          customer: { id, name, email, phone: body.phone?.trim() || "+1-555-0100", city: body.city.trim(), segment, ordersCount: 0, totalSpent: 0, lastOrderAt: today, isDemo: true },
          isDemo: true,
        }, { status: 201 });
      }

      // 6. Suppliers & Purchase Orders
      if (path === "/suppliers" && request.method === "GET") {
        const search = url.searchParams.get("search") ?? "";
        const category = url.searchParams.get("category") ?? "";
        return Response.json({
          suppliers: this.getSuppliers(search, category),
          purchaseOrders: this.getPurchaseOrders(),
          isDemo: true,
        });
      }

      if (path === "/purchase-orders" && request.method === "POST") {
        const body = await request.json<{ supplierId: string; sku: string; quantity: number; status?: "Draft" | "Ordered" }>();
        if (!Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 10000) {
          return Response.json({ error: "Purchase order quantity must be between 1 and 10,000." }, { status: 400 });
        }
        const sup = this.ctx.storage.sql.exec("SELECT id, name FROM demo_suppliers WHERE id = ?", body.supplierId).toArray()[0];
        if (!sup) return Response.json({ error: "Demo supplier not found." }, { status: 404 });
        const prod = this.ctx.storage.sql
          .exec("SELECT sku, name, cost_price FROM demo_products WHERE sku = ? OR id = ?", body.sku, body.sku)
          .toArray()[0];
        if (!prod) return Response.json({ error: `Product "${body.sku}" not found.` }, { status: 404 });

        const id = `po-${crypto.randomUUID().slice(0, 8)}`;
        const poNumber = `DEMO-PO-${Date.now().toString().slice(-6)}`;
        const unitCost = Number(prod.cost_price);
        const totalCost = Math.round(unitCost * body.quantity * 100) / 100;
        const status = body.status ?? "Ordered";
        const createdAt = new Date().toISOString().slice(0, 10);

        this.ctx.storage.sql.exec(
          `INSERT INTO demo_purchase_orders
           (id, po_number, supplier_id, supplier_name, sku, product_name, quantity, unit_cost, total_cost, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, poNumber, String(sup.id), String(sup.name), String(prod.sku), String(prod.name), body.quantity, unitCost, totalCost, status, createdAt,
        );
        return Response.json({
          purchaseOrder: {
            id,
            poNumber,
            supplierId: String(sup.id),
            supplierName: String(sup.name),
            sku: String(prod.sku),
            productName: String(prod.name),
            quantity: body.quantity,
            unitCost,
            totalCost,
            status,
            createdAt,
            isDemo: true,
          },
          isDemo: true,
        }, { status: 201 });
      }

      if (path.startsWith("/purchase-orders/") && path.endsWith("/receive") && request.method === "POST") {
        const id = decodeURIComponent(path.slice("/purchase-orders/".length, -"/receive".length));
        const res = this.ctx.storage.transactionSync(() => {
          const po = this.ctx.storage.sql.exec("SELECT * FROM demo_purchase_orders WHERE id = ?", id).toArray()[0];
          if (!po) return { error: "Purchase order not found.", status: 404 as const };
          if (String(po.status) === "Received") return { error: "This purchase order was already received.", status: 409 as const };
          this.ctx.storage.sql.exec("UPDATE demo_purchase_orders SET status = 'Received' WHERE id = ?", id);
          this.ctx.storage.sql.exec(
            "UPDATE demo_products SET stock_quantity = stock_quantity + ? WHERE sku = ?",
            Number(po.quantity), String(po.sku),
          );
          return { received: true, poNumber: String(po.po_number), sku: String(po.sku), addedQuantity: Number(po.quantity) };
        });
        if ("error" in res) return Response.json({ error: res.error }, { status: res.status });
        return Response.json({ ...res, isDemo: true });
      }

      // 7. Finance & Invoices
      if (path === "/invoices" && request.method === "GET") {
        const search = url.searchParams.get("search") ?? "";
        const status = url.searchParams.get("status") ?? "";
        return Response.json({ ...this.getInvoices(search, status), isDemo: true });
      }

      if (path.startsWith("/invoices/") && path.endsWith("/mark-paid") && request.method === "POST") {
        const id = decodeURIComponent(path.slice("/invoices/".length, -"/mark-paid".length));
        const inv = this.ctx.storage.sql.exec("SELECT * FROM demo_invoices WHERE id = ?", id).toArray()[0];
        if (!inv) return Response.json({ error: "Invoice not found." }, { status: 404 });
        this.ctx.storage.transactionSync(() => {
          this.ctx.storage.sql.exec("UPDATE demo_invoices SET status = 'Paid' WHERE id = ?", id);
          this.ctx.storage.sql.exec("UPDATE demo_orders SET status = 'Completed' WHERE order_id = ? AND status IN ('Pending', 'Overdue')", String(inv.order_id));
        });
        return Response.json({ paid: true, invoiceNumber: String(inv.invoice_number), isDemo: true });
      }

      // 8. Analytics & Reports
      if (path === "/analytics" && request.method === "GET") {
        const sales = this.getSalesSummary();
        const products = this.getAllProducts();
        const customers = this.getCustomers("", "", 500);
        const monthlyTotals = sales.byMonth;
        const avgMonthly = monthlyTotals.length
          ? monthlyTotals.reduce((sum, m) => sum + m.total, 0) / monthlyTotals.length
          : 0;
        const recentMonths = monthlyTotals.slice(-3);
        const recentAvg = recentMonths.length
          ? recentMonths.reduce((sum, m) => sum + m.total, 0) / recentMonths.length
          : avgMonthly;
        const projected90Day = Math.round(recentAvg * 3 * 1.06 * 100) / 100;

        const productMargins = products
          .map((p) => {
            const marginDollar = Math.round((p.unitPrice - p.costPrice) * 100) / 100;
            const marginPct = p.unitPrice > 0 ? Math.round(((p.unitPrice - p.costPrice) / p.unitPrice) * 1000) / 10 : 0;
            return {
              sku: p.sku,
              name: p.name,
              category: p.category,
              unitPrice: p.unitPrice,
              costPrice: p.costPrice,
              marginDollar,
              marginPct,
              stockQuantity: p.stockQuantity,
              stockStatus: p.stockStatus,
              inventoryValue: Math.round(p.unitPrice * p.stockQuantity * 100) / 100,
            };
          })
          .sort((a, b) => b.marginPct - a.marginPct);

        const categoryTurnover = new Map<string, { category: string; skuCount: number; totalUnits: number; retailValue: number; costValue: number; lowOrOutCount: number }>();
        for (const p of products) {
          const entry = categoryTurnover.get(p.category) ?? {
            category: p.category,
            skuCount: 0,
            totalUnits: 0,
            retailValue: 0,
            costValue: 0,
            lowOrOutCount: 0,
          };
          entry.skuCount++;
          entry.totalUnits += p.stockQuantity;
          entry.retailValue = Math.round((entry.retailValue + p.stockQuantity * p.unitPrice) * 100) / 100;
          entry.costValue = Math.round((entry.costValue + p.stockQuantity * p.costPrice) * 100) / 100;
          if (p.stockStatus !== "in_stock") entry.lowOrOutCount++;
          categoryTurnover.set(p.category, entry);
        }

        const churnRows = customers.map((c) => {
          const daysSince = Math.max(0, Math.round((Date.UTC(2026, 11, 5) - Date.parse(c.lastOrderAt)) / 86400_000));
          const risk = daysSince >= 20 ? "High" : daysSince >= 10 ? "Medium" : "Low";
          return {
            id: c.id,
            name: c.name,
            segment: c.segment,
            ordersCount: c.ordersCount,
            totalSpent: c.totalSpent,
            lastOrderAt: c.lastOrderAt,
            daysSinceLastOrder: daysSince,
            churnRisk: risk,
          };
        }).sort((a, b) => b.daysSinceLastOrder - a.daysSinceLastOrder);

        return Response.json({
          revenueByChannel: sales.byChannel,
          salesForecast: {
            historicalMonths: monthlyTotals,
            avgMonthlyRevenue: Math.round(avgMonthly * 100) / 100,
            recent3MonthAvg: Math.round(recentAvg * 100) / 100,
            projected90DayRevenue: projected90Day,
          },
          customerChurn: churnRows,
          productPerformance: productMargins,
          inventoryTurnover: [...categoryTurnover.values()].sort((a, b) => b.retailValue - a.retailValue),
          isDemo: true,
        });
      }

      // 9. Events & Playbook
      if (path === "/events" && request.method === "GET") {
        const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit") ?? "10") || 10));
        const rows = this.ctx.storage.sql
          .exec("SELECT * FROM demo_events ORDER BY occurred_at DESC LIMIT ?", limit)
          .toArray();
        const events: DemoEventRecord[] = rows.map((r) => ({
          eventId: String(r.event_id),
          orgId: String(r.org_id),
          userId: String(r.user_id),
          requestId: String(r.request_id),
          occurredAt: String(r.occurred_at),
          type: String(r.event_type) as DemoEventRecord["type"],
          payload: JSON.parse(String(r.payload_json)) as Record<string, unknown>,
        }));
        return Response.json({ events });
      }

      if (path === "/playbook" && request.method === "GET") {
        const row = this.ctx.storage.sql.exec("SELECT * FROM demo_playbook WHERE org_id = ?", DEMO_ORG_ID).toArray()[0];
        return Response.json(row ? {
          salesTargets: String(row.sales_targets),
          productTerms: String(row.product_terms),
          signOffSteps: String(row.sign_off_steps),
        } : { salesTargets: "", productTerms: "", signOffSteps: "" });
      }

      if (path === "/playbook" && request.method === "PUT") {
        const body = await request.json<DemoPlaybook>();
        this.ctx.storage.sql.exec(
          `INSERT OR REPLACE INTO demo_playbook (org_id, sales_targets, product_terms, sign_off_steps)
           VALUES (?, ?, ?, ?)`,
          DEMO_ORG_ID, body.salesTargets, body.productTerms, body.signOffSteps,
        );
        return Response.json({ saved: true });
      }

      // 10. Reset Demo Data
      if (path === "/reset" && request.method === "POST") {
        this.ctx.storage.transactionSync(() => {
          for (const table of [
            "demo_events",
            "demo_invoices",
            "demo_purchase_orders",
            "demo_orders",
            "demo_products",
            "demo_customers",
            "demo_suppliers",
            "demo_playbook",
          ]) {
            this.ctx.storage.sql.exec(`DELETE FROM ${table}`);
          }
          this.seedAllData();
        });
        return Response.json({ reset: true, productCount: SEED_PRODUCTS.length, isDemo: true });
      }

      return Response.json({ error: "DemoStore route not found." }, { status: 404 });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "DemoStore operation failed." }, { status: 500 });
    }
  }
}

export function getDemoStoreStub(env: Env): DurableObjectStub<DemoStore> {
  const id = env.DEMO_STORE.idFromName("stockroom-demo-v1");
  return env.DEMO_STORE.get(id);
}

export async function callDemoStore<T = unknown>(
  env: Env,
  path: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T }> {
  const stub = getDemoStoreStub(env);
  const response = await stub.fetch(`https://demo-store${path}`, init);
  const data = await response.json<T>();
  return { ok: response.ok, status: response.status, data };
}
