import type { Pool, PoolClient } from "pg";

export type StockItem = { sku: string; name: string; quantityOnHand: number; reorderPoint: number; supplierName: string | null };
export type PurchaseOrderLine = { sku: string; quantity: number };
export type Supplier = { supplierId: string; name: string; contactEmail: string | null; leadTimeDays: number };
export type ProductInput = { sku: string; supplierId: string; name: string; description: string; reorderPoint: number; unitCost: number };
export type PurchaseOrderSummary = { purchaseOrderId: string; supplierName: string; status: string; lineCount: number; createdAt: string };

export function validStockAdjustment(quantityDelta: number): boolean {
  return Number.isSafeInteger(quantityDelta) && quantityDelta !== 0 && Math.abs(quantityDelta) <= 10000;
}

export interface InventoryStore {
  listStock(orgId: string, limit: number): Promise<StockItem[]>;
  listSuppliers(orgId: string, limit: number): Promise<Supplier[]>;
  addSupplier(orgId: string, supplier: Omit<Supplier, "supplierId">): Promise<Supplier>;
  createProduct(orgId: string, product: ProductInput): Promise<{ sku: string; name: string }>;
  adjustStock(orgId: string, userId: string, sku: string, quantityDelta: number, note: string): Promise<StockItem>;
  createPurchaseOrder(orgId: string, userId: string, supplierId: string, lines: PurchaseOrderLine[]): Promise<{ purchaseOrderId: string; lineCount: number }>;
  listPurchaseOrders(orgId: string, limit: number): Promise<PurchaseOrderSummary[]>;
}

export function createPgInventoryStore(connectionString: string): InventoryStore {
  let poolPromise: Promise<Pool> | undefined;
  const getPool = (): Promise<Pool> => {
    poolPromise ??= import("pg").then(({ Pool: PoolConstructor }) => new PoolConstructor({ connectionString, max: 1 }));
    return poolPromise;
  };
  const withTenant = async <T>(orgId: string, action: (client: PoolClient) => Promise<T>): Promise<T> => {
    const client = await (await getPool()).connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
      const result = await action(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  };
  return {
    listStock(orgId, limit) {
      return withTenant(orgId, async (client) => {
        const result = await client.query<{
          sku: string; name: string; quantity_on_hand: number; reorder_point: number; supplier_name: string | null;
        }>(
          `SELECT p.sku, p.name, p.quantity_on_hand, p.reorder_point, s.name AS supplier_name
           FROM inventory_products p LEFT JOIN inventory_suppliers s
             ON s.org_id = p.org_id AND s.supplier_id = p.supplier_id
           WHERE p.org_id = $1 ORDER BY p.name LIMIT $2`,
          [orgId, limit],
        );
        return result.rows.map((row) => ({
          sku: row.sku, name: row.name, quantityOnHand: row.quantity_on_hand,
          reorderPoint: row.reorder_point, supplierName: row.supplier_name,
        }));
      });
    },
    listSuppliers(orgId, limit) {
      return withTenant(orgId, async (client) => {
        const result = await client.query<{ supplier_id: string; name: string; contact_email: string | null; lead_time_days: number }>(
          "SELECT supplier_id, name, contact_email, lead_time_days FROM inventory_suppliers WHERE org_id = $1 ORDER BY name LIMIT $2",
          [orgId, limit],
        );
        return result.rows.map((row) => ({ supplierId: row.supplier_id, name: row.name, contactEmail: row.contact_email, leadTimeDays: row.lead_time_days }));
      });
    },
    addSupplier(orgId, supplier) {
      return withTenant(orgId, async (client) => {
        const result = await client.query<{ supplier_id: string; name: string; contact_email: string | null; lead_time_days: number }>(
          `INSERT INTO inventory_suppliers (org_id, name, contact_email, lead_time_days)
           VALUES ($1, $2, $3, $4) RETURNING supplier_id, name, contact_email, lead_time_days`,
          [orgId, supplier.name, supplier.contactEmail, supplier.leadTimeDays],
        );
        const row = result.rows[0];
        if (!row) throw new Error("Could not save supplier.");
        return { supplierId: row.supplier_id, name: row.name, contactEmail: row.contact_email, leadTimeDays: row.lead_time_days };
      });
    },
    createProduct(orgId, product) {
      return withTenant(orgId, async (client) => {
        const result = await client.query<{ sku: string; name: string }>(
          `INSERT INTO inventory_products (org_id, sku, supplier_id, name, description, reorder_point, unit_cost)
           SELECT $1, $2, s.supplier_id, $4, $5, $6, $7
           FROM inventory_suppliers s WHERE s.org_id = $1 AND s.supplier_id = $3
           RETURNING sku, name`,
          [orgId, product.sku, product.supplierId, product.name, product.description, product.reorderPoint, product.unitCost],
        );
        if (!result.rows[0]) throw new Error("Supplier not found for this company.");
        return result.rows[0];
      });
    },
    adjustStock(orgId, userId, sku, quantityDelta, note) {
      if (!validStockAdjustment(quantityDelta)) throw new Error("Quantity change must be a non-zero whole number within 10,000 units.");
      return withTenant(orgId, async (client) => {
        const updated = await client.query<{
          sku: string; name: string; quantity_on_hand: number; reorder_point: number; supplier_name: string | null;
        }>(
          `UPDATE inventory_products p SET quantity_on_hand = p.quantity_on_hand + $3, updated_at = now()
           FROM inventory_suppliers s
           WHERE p.org_id = $1 AND p.sku = $2
             AND p.quantity_on_hand + $3 >= 0
             AND s.org_id = p.org_id AND s.supplier_id = p.supplier_id
           RETURNING p.sku, p.name, p.quantity_on_hand, p.reorder_point, s.name AS supplier_name`,
          [orgId, sku, quantityDelta],
        );
        const row = updated.rows[0];
        if (!row) throw new Error("Product not found or adjustment would make stock negative.");
        await client.query(
          `INSERT INTO inventory_movements (org_id, sku, changed_by, quantity_delta, note)
           VALUES ($1, $2, $3, $4, $5)`,
          [orgId, sku, userId, quantityDelta, note],
        );
        return { sku: row.sku, name: row.name, quantityOnHand: row.quantity_on_hand, reorderPoint: row.reorder_point, supplierName: row.supplier_name };
      });
    },
    createPurchaseOrder(orgId, userId, supplierId, lines) {
      if (!lines.length) throw new Error("Add at least one product to the purchase order.");
      return withTenant(orgId, async (client) => {
        const supplier = await client.query("SELECT 1 FROM inventory_suppliers WHERE org_id = $1 AND supplier_id = $2", [orgId, supplierId]);
        if (!supplier.rowCount) throw new Error("Supplier not found for this company.");
        const purchaseOrderId = crypto.randomUUID();
        await client.query(
          "INSERT INTO inventory_purchase_orders (org_id, purchase_order_id, supplier_id, created_by) VALUES ($1, $2, $3, $4)",
          [orgId, purchaseOrderId, supplierId, userId],
        );
        for (const line of lines) {
          const inserted = await client.query(
            `INSERT INTO inventory_purchase_order_lines (org_id, purchase_order_id, sku, quantity)
             SELECT $1, $2, p.sku, $4 FROM inventory_products p
             WHERE p.org_id = $1 AND p.sku = $3 AND $4 > 0`,
            [orgId, purchaseOrderId, line.sku, line.quantity],
          );
          if (!inserted.rowCount) throw new Error(`Product ${line.sku} is unavailable for this company.`);
        }
        return { purchaseOrderId, lineCount: lines.length };
      });
    },
    listPurchaseOrders(orgId, limit) {
      return withTenant(orgId, async (client) => {
        const result = await client.query<{
          purchase_order_id: string; supplier_name: string; status: string; line_count: string; created_at: Date;
        }>(
          `SELECT po.purchase_order_id, s.name AS supplier_name, po.status, count(pol.sku)::text AS line_count, po.created_at
           FROM inventory_purchase_orders po
           JOIN inventory_suppliers s ON s.org_id = po.org_id AND s.supplier_id = po.supplier_id
           LEFT JOIN inventory_purchase_order_lines pol ON pol.org_id = po.org_id AND pol.purchase_order_id = po.purchase_order_id
           WHERE po.org_id = $1 GROUP BY po.org_id, po.purchase_order_id, s.name
           ORDER BY po.created_at DESC LIMIT $2`,
          [orgId, limit],
        );
        return result.rows.map((row) => ({
          purchaseOrderId: row.purchase_order_id, supplierName: row.supplier_name, status: row.status,
          lineCount: Number(row.line_count), createdAt: row.created_at.toISOString(),
        }));
      });
    },
  };
}
