import type { Pool, PoolClient } from "pg";
import type { Draft } from "./userState";

export interface OrderStore {
  createFromDraft(orgId: string, draft: Draft): Promise<string>;
}

export function createPgOrderStore(connectionString: string): OrderStore {
  let poolPromise: Promise<Pool> | undefined;
  const getPool = (): Promise<Pool> => {
    poolPromise ??= import("pg").then(({ Pool: PoolConstructor }) => new PoolConstructor({ connectionString, max: 1 }));
    return poolPromise;
  };

  return {
    async createFromDraft(orgId, draft) {
      if (!draft.lines.length) throw new Error("The draft is empty.");
      const client: PoolClient = await (await getPool()).connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
        const orderId = `draft:${draft.draftId}`;
        await client.query(
          `INSERT INTO orders (org_id, order_id, customer_id, ordered_at)
           VALUES ($1, $2, $3, now()) ON CONFLICT (org_id, order_id) DO NOTHING`,
          [orgId, orderId, draft.customerId],
        );
        const existing = await client.query<{ customer_id: string }>(
          "SELECT customer_id FROM orders WHERE org_id = $1 AND order_id = $2",
          [orgId, orderId],
        );
        if (existing.rows[0]?.customer_id !== draft.customerId) {
          throw new Error("This draft ID is already associated with a different customer.");
        }
        for (const [index, line] of draft.lines.entries()) {
          await client.query(
            `INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
             SELECT $1, $2, $3, p.product_id, $4, p.base_price
             FROM products p
             WHERE p.org_id = $1 AND p.product_id = $5
             ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
            [orgId, orderId, index + 1, line.quantity, line.sku],
          );
        }
        const saved = await client.query<{ count: string }>(
          "SELECT count(*) FROM order_items WHERE org_id = $1 AND order_id = $2",
          [orgId, orderId],
        );
        if (Number(saved.rows[0]?.count) !== draft.lines.length) {
          throw new Error("One or more products no longer exist; the order was not submitted.");
        }
        await client.query("COMMIT");
        return orderId;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
