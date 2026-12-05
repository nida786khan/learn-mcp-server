import { z } from "zod";
import type { PoolClient } from "pg";

const eventBaseSchema = z.object({
  eventId: z.string().uuid(),
  orgId: z.string().min(1).max(128),
  userId: z.string().min(1).max(128),
  requestId: z.string().uuid(),
  occurredAt: z.string().datetime(),
});

export const orderCreatedEventSchema = eventBaseSchema.extend({
  type: z.literal("order.created"),
  payload: z.object({
    orderId: z.string().min(1).max(128),
    customerId: z.string().min(1).max(128),
    total: z.number().finite().nonnegative(),
    currency: z.literal("USD"),
  }),
});

export const salesThresholdReachedEventSchema = eventBaseSchema.extend({
  type: z.literal("sales.threshold_reached"),
  payload: z.object({
    thresholdId: z.string().min(1).max(128),
    threshold: z.number().finite().positive(),
    actual: z.number().finite().nonnegative(),
    period: z.string().min(1).max(32),
    currency: z.literal("USD"),
  }).refine((value) => value.actual >= value.threshold, "actual sales must meet or exceed the threshold"),
});

export const domainEventSchema = z.discriminatedUnion("type", [
  orderCreatedEventSchema,
  salesThresholdReachedEventSchema,
]);

export type OrderCreatedEvent = z.infer<typeof orderCreatedEventSchema>;
export type SalesThresholdReachedEvent = z.infer<typeof salesThresholdReachedEventSchema>;
export type DomainEvent = z.infer<typeof domainEventSchema>;

export function createSalesThresholdEvent(
  context: Omit<SalesThresholdReachedEvent, "type" | "payload">,
  payload: SalesThresholdReachedEvent["payload"],
): SalesThresholdReachedEvent {
  return salesThresholdReachedEventSchema.parse({ ...context, type: "sales.threshold_reached", payload });
}

export type OutboxRecord = {
  eventId: string;
  orgId: string;
  userId: string;
  requestId: string;
  type: DomainEvent["type"];
  aggregateId: string;
  payload: DomainEvent["payload"];
};

export function outboxRecordFor(event: DomainEvent): OutboxRecord {
  const aggregateId = event.type === "order.created" ? event.payload.orderId : event.payload.thresholdId;
  return {
    eventId: event.eventId,
    orgId: event.orgId,
    userId: event.userId,
    requestId: event.requestId,
    type: event.type,
    aggregateId,
    payload: event.payload,
  };
}

export async function insertOutboxRecord(client: Pick<PoolClient, "query">, event: DomainEvent): Promise<void> {
  const record = outboxRecordFor(event);
  await client.query(
    `INSERT INTO domain_event_outbox
       (event_id, org_id, actor_user_id, request_id, event_type, aggregate_id, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     ON CONFLICT (org_id, aggregate_id, event_type) DO NOTHING`,
    [record.eventId, record.orgId, record.userId, record.requestId, record.type, record.aggregateId, JSON.stringify(record.payload)],
  );
}

export interface EventQueuePublisher {
  send(event: DomainEvent): Promise<unknown>;
}

export interface EventConsumerStore {
  consumeOnce(event: DomainEvent): Promise<boolean>;
}

export async function publishDomainEvent(publisher: EventQueuePublisher, event: DomainEvent): Promise<void> {
  await publisher.send(domainEventSchema.parse(event));
}

export async function markDomainEventPublished(env: Env, orgId: string, eventId: string): Promise<void> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    await client.query(
      `UPDATE domain_event_outbox
       SET published_at = COALESCE(published_at, now()), attempts = attempts + 1
       WHERE org_id = $1 AND event_id = $2`,
      [orgId, eventId],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

export async function consumeDomainEvent(
  event: DomainEvent,
  store: EventConsumerStore,
  isCurrentMember: (orgId: string, userId: string) => Promise<boolean>,
): Promise<"processed" | "duplicate" | "membership_revoked"> {
  const parsed = domainEventSchema.parse(event);
  if (!(await isCurrentMember(parsed.orgId, parsed.userId))) return "membership_revoked";
  return (await store.consumeOnce(parsed)) ? "processed" : "duplicate";
}

export class InMemoryEventStore implements EventConsumerStore {
  private readonly events = new Map<string, DomainEvent>();

  async consumeOnce(event: DomainEvent): Promise<boolean> {
    if (this.events.has(event.eventId)) return false;
    this.events.set(event.eventId, structuredClone(event));
    return true;
  }

  async listRecent(orgId: string, limit: number): Promise<DomainEvent[]> {
    return [...this.events.values()]
      .filter((event) => event.orgId === orgId)
      .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
      .slice(0, limit);
  }
}

export async function listRecentDomainEvents(env: Env, orgId: string, limit: number): Promise<DomainEvent[]> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    const result = await client.query<{
      event_id: string;
      org_id: string;
      actor_user_id: string;
      request_id: string;
      event_type: DomainEvent["type"];
      payload: DomainEvent["payload"];
      created_at: Date;
    }>(
      `SELECT event_id, org_id, actor_user_id, request_id, event_type, payload, created_at
       FROM domain_event_outbox
       WHERE org_id = $1
       ORDER BY created_at DESC, event_id DESC
       LIMIT $2`,
      [orgId, limit],
    );
    await client.query("COMMIT");
    return result.rows.map((row) => domainEventSchema.parse({
      eventId: row.event_id,
      orgId: row.org_id,
      userId: row.actor_user_id,
      requestId: row.request_id,
      occurredAt: row.created_at.toISOString(),
      type: row.event_type,
      payload: row.payload,
    }));
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

export function createPgEventConsumerStore(connectionString: string): EventConsumerStore {
  return {
    async consumeOnce(event) {
      const { Pool } = await import("pg");
      const pool = new Pool({ connectionString, max: 1 });
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [event.orgId]);
        const result = await client.query(
          `UPDATE domain_event_outbox
           SET processed_at = now()
           WHERE event_id = $1 AND org_id = $2 AND processed_at IS NULL`,
          [event.eventId, event.orgId],
        );
        await client.query("COMMIT");
        return (result.rowCount ?? 0) === 1;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
        await pool.end();
      }
    },
  };
}
