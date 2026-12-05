import type Stripe from "stripe";
import { z } from "zod";

const webhookEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  created: z.number().int().nonnegative(),
  data: z.object({ object: z.unknown() }),
});

export type BillingEvent = Pick<Stripe.Event, "id" | "type" | "created" | "data">;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index++) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}

export async function verifyStripeSignature(
  body: string,
  header: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const fields = header.split(",").map((part) => part.trim().split("=", 2));
  const timestamp = fields.find(([key]) => key === "t")?.[1];
  const signatures = fields.filter(([key]) => key === "v1").map(([, value]) => value);
  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  const eventTime = Number(timestamp);
  if (!Number.isSafeInteger(eventTime) || Math.abs(nowSeconds - eventTime) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`)));
  const expected = bytesToHex(digest);
  return signatures.some((signature) => constantTimeEqual(signature, expected));
}

export function parseBillingEvent(rawBody: string): BillingEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const result = webhookEventSchema.safeParse(parsed);
  return result.success ? result.data as BillingEvent : null;
}

export function isNewerBillingEvent(incomingCreated: number, storedCreated: number): boolean {
  return Number.isSafeInteger(incomingCreated) && incomingCreated > storedCreated;
}

export interface BillingEventStore {
  claim(eventId: string): Promise<boolean>;
  release(eventId: string): Promise<void>;
}

export async function processBillingEvent(
  event: BillingEvent,
  store: BillingEventStore,
  apply: (event: BillingEvent) => Promise<void>,
): Promise<"applied" | "duplicate"> {
  if (!(await store.claim(event.id))) return "duplicate";
  try {
    await apply(event);
    return "applied";
  } catch (error) {
    await store.release(event.id);
    throw error;
  }
}
