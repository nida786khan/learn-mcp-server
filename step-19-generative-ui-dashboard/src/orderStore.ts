import type { Pool, PoolClient } from "pg";
import type { Draft } from "./userState";
import { insertOutboxRecord, type DomainEvent } from "./events";

export interface OrderStore {
  createFromDraft(orgId: string, userId: string, requestId: string, draft: Draft): Promise<{ orderId: string; event: DomainEvent }>;
  listRecent(orgId: string, limit: number): Promise<Array<{ orderId: string; customer: string; total: number }>>;
}

export function createPgOrderStore(connectionString: string): OrderStore {
  let poolPromise: Promise<Pool> | undefined;
  const getPool = (): Promise<Pool> => {
    poolPromise ??= import("pg").then(({ Pool: PoolConstructor }) => new PoolConstructor({ connectionString, max: 1 }));
    return poolPromise;
  };

  return {
    async listRecent(orgId, limit) {
      const client: PoolClient = await (await getPool()).connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
        const result = await client.query<{ order_id: string; customer: string; total: string }>(
          `SELECT o.order_id, c.name AS customer,
                  COALESCE(sum(i.quantity * i.unit_price), 0)::text AS total
           FROM orders o
           JOIN customers c USING (org_id, customer_id)
           LEFT JOIN order_items i USING (org_id, order_id)
           WHERE o.org_id = $1
           GROUP BY o.org_id, o.order_id, o.ordered_at, c.name
           ORDER BY o.ordered_at DESC, o.order_id
           LIMIT $2`,
          [orgId, limit],
        );
        await client.query("COMMIT");
        return result.rows.map((row) => ({
          orderId: row.order_id,
          customer: row.customer,
          total: Number(row.total),
        }));
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async createFromDraft(orgId, userId, requestId, draft) {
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
        const totalResult = await client.query<{ total: string }>(
          "SELECT COALESCE(sum(quantity * unit_price), 0)::text AS total FROM order_items WHERE org_id = $1 AND order_id = $2",
          [orgId, orderId],
        );
        const existingEvent = await client.query<{
          event_id: string;
          org_id: string;
          actor_user_id: string;
          request_id: string;
          payload: { orderId: string; customerId: string; total: number; currency: "USD" };
          created_at: Date;
        }>(
          `SELECT event_id, org_id, actor_user_id, request_id, payload, created_at
           FROM domain_event_outbox
           WHERE org_id = $1 AND aggregate_id = $2 AND event_type = 'order.created'`,
          [orgId, orderId],
        );
        if (!existingEvent.rows[0]) {
          const event: DomainEvent = {
            eventId: crypto.randomUUID(),
            orgId,
            userId,
            requestId,
            occurredAt: new Date().toISOString(),
            type: "order.created",
            payload: { orderId, customerId: draft.customerId, total: Number(totalResult.rows[0]?.total ?? 0), currency: "USD" },
          };
          await insertOutboxRecord(client, event);
        }
        const storedEvent = existingEvent.rows[0] ?? (await client.query<{
          event_id: string;
          org_id: string;
          actor_user_id: string;
          request_id: string;
          payload: { orderId: string; customerId: string; total: number; currency: "USD" };
          created_at: Date;
        }>(
          `SELECT event_id, org_id, actor_user_id, request_id, payload, created_at
           FROM domain_event_outbox
           WHERE org_id = $1 AND aggregate_id = $2 AND event_type = 'order.created'`,
          [orgId, orderId],
        )).rows[0];
        if (!storedEvent) throw new Error("The order was saved but its outbox event could not be read.");
        await client.query("COMMIT");
        return {
          orderId,
          event: {
            eventId: storedEvent.event_id,
            orgId: storedEvent.org_id,
            userId: storedEvent.actor_user_id,
            requestId: storedEvent.request_id,
            occurredAt: storedEvent.created_at.toISOString(),
            type: "order.created",
            payload: storedEvent.payload,
          },
        };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
