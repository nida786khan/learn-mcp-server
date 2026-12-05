import { describe, expect, it } from "vitest";
import { consumeImportMessage, parseImportCsv, type ImportEnvelope, type ImportRow, type ImportStore } from "../src/imports";

function memoryStore() {
  const rows = new Map<string, { status: "done" | "failed"; payload?: ImportRow; reason?: string }>();
  const store: ImportStore = {
    async start() {},
    async ownsImport() { return true; },
    async saveRow(envelope, rowNumber, payload) {
      const key = `${envelope.orgId}:${envelope.importId}:${rowNumber}`;
      if (!rows.has(key)) rows.set(key, { status: "done", payload });
    },
    async failRow(envelope, rowNumber, reason) {
      const key = `${envelope.orgId}:${envelope.importId}:${rowNumber}`;
      if (rows.get(key)?.status !== "done") rows.set(key, { status: "failed", reason });
    },
    async status() {
      return undefined;
    },
  };
  return { store, rows };
}

const envelope: ImportEnvelope = { orgId: "org-test", userId: "user-test", requestId: "request-test", importId: "import-test" };

describe("queue import processing", () => {
  it("validates the CSV header and reports malformed rows", () => {
    const parsed = parseImportCsv("customer_id,product_id,quantity,unit_price\nc1,p1,2,12.50\nc2,p2,nope,9");
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.errors[0]?.rowNumber).toBe(3);
    expect(() => parseImportCsv("wrong,header\nx,y")).toThrow("CSV header");
  });

  it("is idempotent when a queue message is delivered twice", async () => {
    const { store, rows } = memoryStore();
    const message = {
      ...envelope,
      rows: [{ rowNumber: 2, data: { customerId: "c1", productId: "p1", quantity: 2, unitPrice: 12.5 } }],
    };
    await consumeImportMessage(message, store);
    await consumeImportMessage(message, store);
    expect(rows.size).toBe(1);
  });

  it("does not collide for otherwise identical rows from different companies", async () => {
    const { store, rows } = memoryStore();
    const row = { rowNumber: 2, data: { customerId: "c1", productId: "p1", quantity: 1, unitPrice: 2 } };
    await consumeImportMessage({ ...envelope, rows: [row] }, store);
    await consumeImportMessage({ ...envelope, orgId: "org-other", rows: [row] }, store);
    expect(rows.size).toBe(2);
  });

  it("marks rows failed when a message reaches the dead-letter consumer", async () => {
    const { store, rows } = memoryStore();
    await consumeImportMessage({
      ...envelope,
      rows: [{ rowNumber: 2, data: { customerId: "c1", productId: "p1", quantity: 1, unitPrice: 2 } }],
    }, store, true);
    expect(rows.get("org-test:import-test:2")).toMatchObject({ status: "failed" });
  });

  it("does not turn a successfully imported row into a failure on dead-letter replay", async () => {
    const { store, rows } = memoryStore();
    const message = {
      ...envelope,
      rows: [{ rowNumber: 2, data: { customerId: "c1", productId: "p1", quantity: 1, unitPrice: 2 } }],
    };
    await consumeImportMessage(message, store);
    await consumeImportMessage(message, store, true);
    expect(rows.get("org-test:import-test:2")).toMatchObject({ status: "done" });
  });

  it("ignores queue messages that do not match an import envelope", async () => {
    const { store, rows } = memoryStore();
    const guardedStore: ImportStore = { ...store, async ownsImport() { return false; } };
    await consumeImportMessage({
      ...envelope,
      rows: [{ rowNumber: 2, data: { customerId: "c1", productId: "p1", quantity: 1, unitPrice: 2 } }],
    }, guardedStore);
    expect(rows.size).toBe(0);
  });

  it("refuses remaining rows when the user's membership has been removed", async () => {
    const { store, rows } = memoryStore();
    await consumeImportMessage({
      ...envelope,
      rows: [{ rowNumber: 2, data: { customerId: "c1", productId: "p1", quantity: 1, unitPrice: 2 } }],
    }, store, false, async () => false);
    expect(rows.get("org-test:import-test:2")).toMatchObject({
      status: "failed",
      reason: expect.stringContaining("no longer has an eligible company membership"),
    });
  });
});
