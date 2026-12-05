import { describe, expect, it } from "vitest";
import {
  consumeDomainEvent,
  createSalesThresholdEvent,
  domainEventSchema,
  InMemoryEventStore,
  outboxRecordFor,
  publishDomainEvent,
  type DomainEvent,
  type EventQueuePublisher,
} from "../src/events";

const orderEvent = (overrides: Partial<DomainEvent> = {}): DomainEvent => domainEventSchema.parse({
  eventId: "2f95b070-84c0-4b54-a710-03e38781b89b",
  orgId: "org-a",
  userId: "user-a",
  requestId: "f3da1731-45b2-4c65-9177-5fda23eed73d",
  occurredAt: "2026-12-04T12:00:00.000Z",
  type: "order.created",
  payload: { orderId: "ord-1", customerId: "cust-1", total: 45, currency: "USD" },
  ...overrides,
});

describe("domain events and outbox shape", () => {
  it("defines order.created and sales.threshold_reached payloads", () => {
    expect(orderEvent().type).toBe("order.created");
    const threshold = createSalesThresholdEvent({
      eventId: "3f95b070-84c0-4b54-a710-03e38781b89b",
      orgId: "org-a",
      userId: "user-a",
      requestId: "e3da1731-45b2-4c65-9177-5fda23eed73d",
      occurredAt: "2026-12-04T12:00:00.000Z",
    }, { thresholdId: "monthly-target", threshold: 1000, actual: 1200, period: "2026-12", currency: "USD" });
    expect(threshold.type).toBe("sales.threshold_reached");
    expect(threshold.payload.actual).toBeGreaterThan(threshold.payload.threshold);
    expect(() => createSalesThresholdEvent({
      eventId: "3f95b070-84c0-4b54-a710-03e38781b89b",
      orgId: "org-a",
      userId: "user-a",
      requestId: "e3da1731-45b2-4c65-9177-5fda23eed73d",
      occurredAt: "2026-12-04T12:00:00.000Z",
    }, { thresholdId: "monthly-target", threshold: 1000, actual: 900, period: "2026-12", currency: "USD" })).toThrow();
  });

  it("keeps the transactional outbox metadata and business payload together", () => {
    expect(outboxRecordFor(orderEvent())).toEqual({
      eventId: "2f95b070-84c0-4b54-a710-03e38781b89b",
      orgId: "org-a",
      userId: "user-a",
      requestId: "f3da1731-45b2-4c65-9177-5fda23eed73d",
      type: "order.created",
      aggregateId: "ord-1",
      payload: { orderId: "ord-1", customerId: "cust-1", total: 45, currency: "USD" },
    });
  });
});

describe("queue publisher and consumer test doubles", () => {
  it("publishes an event and treats repeated event IDs as idempotent", async () => {
    const sent: DomainEvent[] = [];
    const publisher: EventQueuePublisher = { async send(event) { sent.push(event); } };
    const store = new InMemoryEventStore();
    const event = orderEvent();

    await publishDomainEvent(publisher, event);
    await publishDomainEvent(publisher, event);
    const first = await consumeDomainEvent(event, store, async () => true);
    const duplicate = await consumeDomainEvent(event, store, async () => true);

    expect(sent).toHaveLength(2);
    expect(first).toBe("processed");
    expect(duplicate).toBe("duplicate");
    expect(await store.listRecent("org-a", 10)).toHaveLength(1);
  });

  it("does not store revoked users' events or reveal another tenant's events", async () => {
    const store = new InMemoryEventStore();
    await consumeDomainEvent(orderEvent(), store, async (orgId) => orgId === "org-a");
    await consumeDomainEvent(orderEvent({
      eventId: "4f95b070-84c0-4b54-a710-03e38781b89b",
      orgId: "org-b",
      userId: "user-b",
    }), store, async () => false);

    expect(await store.listRecent("org-a", 10)).toHaveLength(1);
    expect(await store.listRecent("org-b", 10)).toHaveLength(0);
    expect(await consumeDomainEvent(orderEvent({
      eventId: "5f95b070-84c0-4b54-a710-03e38781b89b",
      orgId: "org-b",
      userId: "user-b",
    }), store, async () => false)).toBe("membership_revoked");
  });
});
