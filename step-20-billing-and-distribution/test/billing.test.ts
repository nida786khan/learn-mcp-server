import { describe, expect, it } from "vitest";
import { isNewerBillingEvent, parseBillingEvent, processBillingEvent, verifyStripeSignature, type BillingEventStore } from "../src/billing";

async function signature(body: string, timestamp: number, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`)));
  return `t=${timestamp},v1=${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

describe("Stripe webhook validation and billing idempotency", () => {
  it("accepts a current valid signature and rejects a tampered body", async () => {
    const body = JSON.stringify({ id: "evt_test_1", type: "invoice.paid", created: 1000, data: { object: {} } });
    const header = await signature(body, 1000, "whsec_test_only");
    expect(await verifyStripeSignature(body, header, "whsec_test_only", 1000)).toBe(true);
    expect(await verifyStripeSignature(`${body} `, header, "whsec_test_only", 1000)).toBe(false);
  });

  it("rejects stale signatures and malformed event payloads", async () => {
    const body = JSON.stringify({ id: "evt_test_1", type: "invoice.paid", created: 1000, data: { object: {} } });
    const header = await signature(body, 1000, "whsec_test_only");
    expect(await verifyStripeSignature(body, header, "whsec_test_only", 1400)).toBe(false);
    expect(parseBillingEvent('{"id":"missing-fields"}')).toBeNull();
  });

  it("applies an event once and releases its id when processing fails", async () => {
    const claimed = new Set<string>();
    const store: BillingEventStore = {
      async claim(id) { if (claimed.has(id)) return false; claimed.add(id); return true; },
      async release(id) { claimed.delete(id); },
    };
    const event = parseBillingEvent(JSON.stringify({ id: "evt_1", type: "customer.subscription.updated", created: 10, data: { object: {} } }));
    if (!event) throw new Error("Expected a valid fixture.");
    let applied = 0;
    expect(await processBillingEvent(event, store, async () => { applied++; })).toBe("applied");
    expect(await processBillingEvent(event, store, async () => { applied++; })).toBe("duplicate");
    expect(applied).toBe(1);
    await expect(processBillingEvent({ ...event, id: "evt_retry" }, store, async () => { throw new Error("transient"); })).rejects.toThrow("transient");
    expect(await processBillingEvent({ ...event, id: "evt_retry" }, store, async () => undefined)).toBe("applied");
  });

  it("ignores out-of-order subscription events", () => {
    expect(isNewerBillingEvent(12, 11)).toBe(true);
    expect(isNewerBillingEvent(11, 12)).toBe(false);
  });
});
