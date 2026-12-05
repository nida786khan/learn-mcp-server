import type { Pool, PoolClient } from "pg";
import { DEMO_ORG_ID, DEMO_USER_ID } from "./demoAuth";

export type DemoOrder = {
  orderId: string;
  customerName: string;
  orderedAt: string;
  total: number;
};

export type DemoCustomer = {
  customerId: string;
  name: string;
  email: string;
  city: string;
};

export type DemoSalesSummary = {
  orderCount: number;
  totalSales: number;
  currency: "USD";
};

export type DemoOrderLineInput = { productId: string; quantity: number };
export type CreatedDemoOrder = { orderId: string; lineCount: number; total: number };

export interface DemoDataStore {
  seed(): Promise<void>;
  reset(): Promise<void>;
  createOrder(customerId: string, lines: DemoOrderLineInput[]): Promise<CreatedDemoOrder>;
  listOrders(limit: number): Promise<DemoOrder[]>;
  listCustomers(limit: number): Promise<DemoCustomer[]>;
  getSalesSummary(): Promise<DemoSalesSummary>;
}

const supplierRows = [
  ["00000000-0000-4000-8000-000000000101", "DEMO · Northstar Wholesale", "orders@northstar.example.invalid", 3],
  ["00000000-0000-4000-8000-000000000102", "DEMO · Harbor Goods", "supply@harbor.example.invalid", 5],
];

const customerRows = [
  ["demo-customer-1", "DEMO · Greenway Grocers", "buyer+greenway@example.invalid", "Portland"],
  ["demo-customer-2", "DEMO · Alder Street Market", "purchasing+alder@example.invalid", "Seattle"],
  ["demo-customer-3", "DEMO · Field & Foundry", "orders+fieldfoundry@example.invalid", "Vancouver"],
];

const categoryRows = [
  ["demo-category-pantry", "DEMO · Pantry"],
  ["demo-category-beverages", "DEMO · Beverages"],
];

const productRows = [
  ["DEMO-COFFEE", "demo-category-beverages", "DEMO · Single-origin coffee", 24.5, "00000000-0000-4000-8000-000000000101", 12, 8, 11.25, "00000000-0000-4000-8000-000000000301"],
  ["DEMO-OAT", "demo-category-beverages", "DEMO · Oat beverage", 5.2, "00000000-0000-4000-8000-000000000102", 4, 10, 2.1, "00000000-0000-4000-8000-000000000302"],
  ["DEMO-TEA", "demo-category-pantry", "DEMO · Breakfast tea", 12, "00000000-0000-4000-8000-000000000101", 28, 8, 5.4, "00000000-0000-4000-8000-000000000303"],
];

const orderRows = [
  ["demo-order-1001", "demo-customer-1", 1],
  ["demo-order-1002", "demo-customer-2", 5],
  ["demo-order-1003", "demo-customer-3", 11],
];

const orderLineRows = [
  ["demo-order-1001", 1, "DEMO-COFFEE", 2, 24.5],
  ["demo-order-1001", 2, "DEMO-OAT", 10, 5.2],
  ["demo-order-1002", 1, "DEMO-TEA", 4, 12],
  ["demo-order-1003", 1, "DEMO-COFFEE", 1, 24.5],
  ["demo-order-1003", 2, "DEMO-TEA", 2, 12],
];

const purchaseOrderRows = [
  ["00000000-0000-4000-8000-000000000201", "00000000-0000-4000-8000-000000000101"],
  ["00000000-0000-4000-8000-000000000202", "00000000-0000-4000-8000-000000000102"],
];

const purchaseOrderLineRows = [
  ["00000000-0000-4000-8000-000000000201", "DEMO-COFFEE", 24],
  ["00000000-0000-4000-8000-000000000202", "DEMO-OAT", 36],
];

export function createPgDemoDataStore(connectionString: string): DemoDataStore {
  let poolPromise: Promise<Pool> | undefined;
  const getPool = (): Promise<Pool> => {
    poolPromise ??= import("pg").then(({ Pool: PoolConstructor }) => new PoolConstructor({ connectionString, max: 1 }));
    return poolPromise;
  };

  const withDemoTenant = async <T>(action: (client: PoolClient) => Promise<T>): Promise<T> => {
    const client = await (await getPool()).connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [DEMO_ORG_ID]);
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

  const seed = async (client: PoolClient): Promise<void> => {
    for (const [supplierId, name, email, leadTimeDays] of supplierRows) {
      await client.query(
        `INSERT INTO inventory_suppliers (org_id, supplier_id, name, contact_email, lead_time_days)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (org_id, supplier_id) DO NOTHING`,
        [DEMO_ORG_ID, supplierId, name, email, leadTimeDays],
      );
    }
    for (const [customerId, name, email, city] of customerRows) {
      await client.query(
        `INSERT INTO customers (org_id, customer_id, name, email, city)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (org_id, customer_id) DO NOTHING`,
        [DEMO_ORG_ID, customerId, name, email, city],
      );
    }
    for (const [categoryId, name] of categoryRows) {
      await client.query(
        `INSERT INTO categories (org_id, category_id, name)
         VALUES ($1, $2, $3) ON CONFLICT (org_id, category_id) DO NOTHING`,
        [DEMO_ORG_ID, categoryId, name],
      );
    }
    for (const [sku, categoryId, name, price] of productRows) {
      await client.query(
        `INSERT INTO products (org_id, product_id, category_id, name, base_price)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (org_id, product_id) DO NOTHING`,
        [DEMO_ORG_ID, sku, categoryId, name, price],
      );
    }
    for (const [sku, , name, , supplierId, quantityOnHand, reorderPoint, unitCost, movementId] of productRows) {
      await client.query(
        `INSERT INTO inventory_products (org_id, sku, supplier_id, name, description, quantity_on_hand, reorder_point, unit_cost)
         VALUES ($1, $2, $3, $4, 'DEMO DATA · Seeded inventory record', $5, $6, $7)
         ON CONFLICT (org_id, sku) DO NOTHING`,
        [DEMO_ORG_ID, sku, supplierId, name, quantityOnHand, reorderPoint, unitCost],
      );
      await client.query(
        `INSERT INTO inventory_movements (org_id, movement_id, sku, changed_by, quantity_delta, note)
         VALUES ($1, $2, $3, $4, $5, 'DEMO DATA · Opening stock')
         ON CONFLICT (org_id, movement_id) DO NOTHING`,
        [DEMO_ORG_ID, movementId, sku, DEMO_USER_ID, quantityOnHand],
      );
    }
    for (const [orderId, customerId, daysAgo] of orderRows) {
      await client.query(
        `INSERT INTO orders (org_id, order_id, customer_id, ordered_at)
         VALUES ($1, $2, $3, now() - ($4 * interval '1 day'))
         ON CONFLICT (org_id, order_id) DO NOTHING`,
        [DEMO_ORG_ID, orderId, customerId, daysAgo],
      );
    }
    for (const [orderId, lineNo, productId, quantity, unitPrice] of orderLineRows) {
      await client.query(
        `INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
        [DEMO_ORG_ID, orderId, lineNo, productId, quantity, unitPrice],
      );
    }
    for (const [purchaseOrderId, supplierId] of purchaseOrderRows) {
      await client.query(
        `INSERT INTO inventory_purchase_orders (org_id, purchase_order_id, supplier_id, created_by)
         VALUES ($1, $2, $3, $4) ON CONFLICT (org_id, purchase_order_id) DO NOTHING`,
        [DEMO_ORG_ID, purchaseOrderId, supplierId, DEMO_USER_ID],
      );
    }
    for (const [purchaseOrderId, sku, quantity] of purchaseOrderLineRows) {
      await client.query(
        `INSERT INTO inventory_purchase_order_lines (org_id, purchase_order_id, sku, quantity)
         VALUES ($1, $2, $3, $4) ON CONFLICT (org_id, purchase_order_id, sku) DO NOTHING`,
        [DEMO_ORG_ID, purchaseOrderId, sku, quantity],
      );
    }
  };

  return {
    seed() {
      return withDemoTenant(seed);
    },
    reset() {
      return withDemoTenant(async (client) => {
        const tables = [
          "inventory_purchase_order_lines",
          "inventory_purchase_orders",
          "inventory_movements",
          "inventory_products",
          "inventory_suppliers",
          "order_items",
          "orders",
          "products",
          "categories",
          "customers",
        ];
        for (const table of tables) {
          await client.query(`DELETE FROM ${table} WHERE org_id = $1`, [DEMO_ORG_ID]);
        }
        await seed(client);
      });
    },
    createOrder(customerId, lines) {
      if (!lines.length) throw new Error("Add at least one product to the demo order.");
      const quantities = new Map<string, number>();
      for (const line of lines) {
        if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 100) {
          throw new Error("Demo order quantities must be whole numbers from 1 to 100.");
        }
        quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity);
      }
      return withDemoTenant(async (client) => {
        const customer = await client.query(
          "SELECT 1 FROM customers WHERE org_id = $1 AND customer_id = $2",
          [DEMO_ORG_ID, customerId],
        );
        if (!customer.rowCount) throw new Error("Customer not found in the demo database.");

        const orderLines: Array<{ productId: string; quantity: number; unitPrice: number }> = [];
        for (const [productId, quantity] of quantities) {
          const result = await client.query<{ unit_price: string; quantity_on_hand: number }>(
            `SELECT p.base_price::text AS unit_price, ip.quantity_on_hand
             FROM products p
             JOIN inventory_products ip ON ip.org_id = p.org_id AND ip.sku = p.product_id
             WHERE p.org_id = $1 AND p.product_id = $2
             FOR UPDATE OF ip`,
            [DEMO_ORG_ID, productId],
          );
          const product = result.rows[0];
          if (!product) throw new Error(`Product ${productId} is not available in the demo database.`);
          if (product.quantity_on_hand < quantity) throw new Error(`Not enough demo stock for ${productId}.`);
          orderLines.push({ productId, quantity, unitPrice: Number(product.unit_price) });
        }

        const orderId = `demo-order-${crypto.randomUUID()}`;
        await client.query(
          "INSERT INTO orders (org_id, order_id, customer_id, ordered_at) VALUES ($1, $2, $3, now())",
          [DEMO_ORG_ID, orderId, customerId],
        );
        let total = 0;
        for (const [index, line] of orderLines.entries()) {
          await client.query(
            `INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [DEMO_ORG_ID, orderId, index + 1, line.productId, line.quantity, line.unitPrice],
          );
          await client.query(
            `UPDATE inventory_products SET quantity_on_hand = quantity_on_hand - $3, updated_at = now()
             WHERE org_id = $1 AND sku = $2`,
            [DEMO_ORG_ID, line.productId, line.quantity],
          );
          await client.query(
            `INSERT INTO inventory_movements (org_id, sku, changed_by, quantity_delta, note)
             VALUES ($1, $2, $3, $4, $5)`,
            [DEMO_ORG_ID, line.productId, DEMO_USER_ID, -line.quantity, `DEMO DATA · Sale ${orderId}`],
          );
          total += line.unitPrice * line.quantity;
        }
        return { orderId, lineCount: orderLines.length, total: Math.round(total * 100) / 100 };
      });
    },
    listOrders(limit) {
      return withDemoTenant(async (client) => {
        const result = await client.query<{ order_id: string; customer_name: string; ordered_at: Date; total: string }>(
          `SELECT o.order_id, c.name AS customer_name, o.ordered_at,
                  COALESCE(sum(oi.quantity * oi.unit_price), 0)::numeric(12,2)::text AS total
           FROM orders o
           JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
           LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE o.org_id = $1
           GROUP BY o.org_id, o.order_id, c.name
           ORDER BY o.ordered_at DESC LIMIT $2`,
          [DEMO_ORG_ID, limit],
        );
        return result.rows.map((row) => ({
          orderId: row.order_id,
          customerName: row.customer_name,
          orderedAt: row.ordered_at.toISOString(),
          total: Number(row.total),
        }));
      });
    },
    listCustomers(limit) {
      return withDemoTenant(async (client) => {
        const result = await client.query<{ customer_id: string; name: string; email: string; city: string }>(
          `SELECT customer_id, name, email, city FROM customers
           WHERE org_id = $1 ORDER BY name LIMIT $2`,
          [DEMO_ORG_ID, limit],
        );
        return result.rows.map((row) => ({
          customerId: row.customer_id,
          name: row.name,
          email: row.email,
          city: row.city,
        }));
      });
    },
    getSalesSummary() {
      return withDemoTenant(async (client) => {
        const result = await client.query<{ order_count: string; total_sales: string }>(
          `SELECT count(DISTINCT o.order_id)::text AS order_count,
                  COALESCE(sum(oi.quantity * oi.unit_price), 0)::numeric(12,2)::text AS total_sales
           FROM orders o
           LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE o.org_id = $1`,
          [DEMO_ORG_ID],
        );
        const row = result.rows[0];
        return {
          orderCount: Number(row?.order_count ?? 0),
          totalSales: Number(row?.total_sales ?? 0),
          currency: "USD",
        };
      });
    },
  };
}
