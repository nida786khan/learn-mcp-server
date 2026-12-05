import type { Pool, PoolClient } from "pg";

export type ImportEnvelope = { orgId: string; userId: string; requestId: string; importId: string };
export type ImportRow = { customerId: string; productId: string; quantity: number; unitPrice: number };

export interface ImportStore {
  start(envelope: ImportEnvelope, rowCount: number): Promise<void>;
  ownsImport(envelope: ImportEnvelope): Promise<boolean>;
  saveRow(envelope: ImportEnvelope, rowNumber: number, row: ImportRow): Promise<void>;
  failRow(envelope: ImportEnvelope, rowNumber: number, reason: string): Promise<void>;
  status(orgId: string, userId: string, importId: string): Promise<{ total: number; done: number; failed: number; failures: Array<{ rowNumber: number; reason: string }> } | undefined>;
}
export type ParsedImportRow = { rowNumber: number; data?: ImportRow; error?: string };

export function createPgImportStore(connectionString: string): ImportStore {
  let poolPromise: Promise<Pool> | undefined;
  const getPool = (): Promise<Pool> => {
    poolPromise ??= import("pg").then(({ Pool: PoolConstructor }) => new PoolConstructor({ connectionString, max: 1 }));
    return poolPromise;
  };
  async function tenantQuery<T>(orgId: string, run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await (await getPool()).connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return {
    async start(envelope, rowCount) {
      await tenantQuery(envelope.orgId, async (client) => {
        await client.query(
          "INSERT INTO imports (org_id, import_id, user_id, request_id, total_rows) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (org_id, import_id) DO NOTHING",
          [envelope.orgId, envelope.importId, envelope.userId, envelope.requestId, rowCount],
        );
      });
    },
    async ownsImport(envelope) {
      return tenantQuery(envelope.orgId, async (client) => {
        const result = await client.query(
          `SELECT 1 FROM imports
           WHERE org_id = $1 AND import_id = $2 AND user_id = $3 AND request_id = $4`,
          [envelope.orgId, envelope.importId, envelope.userId, envelope.requestId],
        );
        return result.rowCount === 1;
      });
    },
    async saveRow(envelope, rowNumber, row) {
      await tenantQuery(envelope.orgId, async (client) => {
        const owned = await client.query(
          `SELECT 1 FROM imports
           WHERE org_id = $1 AND import_id = $2 AND user_id = $3 AND request_id = $4`,
          [envelope.orgId, envelope.importId, envelope.userId, envelope.requestId],
        );
        if (owned.rowCount !== 1) throw new Error("Import envelope does not match an active import.");
        const orderId = `import:${envelope.importId}:${rowNumber}`;
        await client.query(
          `INSERT INTO orders (org_id, order_id, customer_id, ordered_at)
           VALUES ($1, $2, $3, now()) ON CONFLICT (org_id, order_id) DO NOTHING`,
          [envelope.orgId, orderId, row.customerId],
        );
        await client.query(
          `INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
           VALUES ($1, $2, 1, $3, $4, $5)
           ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
          [envelope.orgId, orderId, row.productId, row.quantity, row.unitPrice],
        );
        await client.query(
          `INSERT INTO import_rows (org_id, import_id, row_number, status, payload)
           VALUES ($1, $2, $3, 'done', $4::jsonb)
           ON CONFLICT (org_id, import_id, row_number) DO NOTHING`,
          [envelope.orgId, envelope.importId, rowNumber, JSON.stringify(row)],
        );
      });
    },
    async failRow(envelope, rowNumber, reason) {
      await tenantQuery(envelope.orgId, async (client) => {
        await client.query(
          `INSERT INTO import_rows (org_id, import_id, row_number, status, error)
           VALUES ($1, $2, $3, 'failed', $4)
           ON CONFLICT (org_id, import_id, row_number) DO UPDATE
           SET status = 'failed', error = EXCLUDED.error
           WHERE import_rows.status != 'done'`,
          [envelope.orgId, envelope.importId, rowNumber, reason.slice(0, 500)],
        );
      });
    },
    async status(orgId, userId, importId) {
      return tenantQuery(orgId, async (client) => {
        const result = await client.query<{ total: number; done: string; failed: string }>(
          `SELECT i.total_rows AS total,
             count(r.*) FILTER (WHERE r.status = 'done') AS done,
             count(r.*) FILTER (WHERE r.status = 'failed') AS failed
           FROM imports i LEFT JOIN import_rows r USING (org_id, import_id)
           WHERE i.org_id = $1 AND i.user_id = $2 AND i.import_id = $3
           GROUP BY i.total_rows`,
          [orgId, userId, importId],
        );
        const row = result.rows[0];
        if (!row) return undefined;
        const failures = await client.query<{ row_number: number; error: string }>(
          `SELECT row_number, error FROM import_rows
           WHERE org_id = $1 AND import_id = $2 AND status = 'failed'
           ORDER BY row_number LIMIT 10`,
          [orgId, importId],
        );
        return {
          total: row.total,
          done: Number(row.done),
          failed: Number(row.failed),
          failures: failures.rows.map((failure) => ({ rowNumber: failure.row_number, reason: failure.error })),
        };
      });
    },
  };
}

export function parseImportCsv(csv: string): { rows: ImportRow[]; errors: Array<{ rowNumber: number; reason: string }>; entries: ParsedImportRow[] } {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2 || lines.length > 5001 || new TextEncoder().encode(csv).byteLength > 128 * 1024) {
    throw new Error("CSV must contain 1â€“5000 data rows and be at most 128 KiB.");
  }
  const header = lines[0].split(",").map((value) => value.trim());
  if (header.join(",") !== "customer_id,product_id,quantity,unit_price") {
    throw new Error("CSV header must be customer_id,product_id,quantity,unit_price.");
  }
  const rows: ImportRow[] = [];
  const errors: Array<{ rowNumber: number; reason: string }> = [];
  const entries: ParsedImportRow[] = [];
  for (const [index, line] of lines.slice(1).entries()) {
    const [customerId, productId, quantityText, priceText] = line.split(",").map((value) => value.trim());
    const quantity = Number(quantityText);
    const unitPrice = Number(priceText);
    if (!customerId || !productId || !Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
      const reason = "Expected customer/product IDs, a positive integer quantity and a non-negative unit price.";
      errors.push({ rowNumber: index + 2, reason });
      entries.push({ rowNumber: index + 2, error: reason });
    } else {
      const data = { customerId, productId, quantity, unitPrice };
      rows.push(data);
      entries.push({ rowNumber: index + 2, data });
    }
  }
  return { rows, errors, entries };
}

export async function consumeImportMessage(
  message: ImportMessage,
  store: ImportStore,
  deadLetter = false,
  authorize: (orgId: string, userId: string) => Promise<boolean> = async () => true,
): Promise<void> {
  if (!(await store.ownsImport(message))) return;
  for (const row of message.rows) {
    if (deadLetter) await store.failRow(message, row.rowNumber, "Queue message exhausted retries and reached the dead-letter queue.");
    else if (!(await authorize(message.orgId, message.userId))) {
      await store.failRow(message, row.rowNumber, "Import refused because the user no longer has an eligible company membership.");
    }
    else if (!row.data) await store.failRow(message, row.rowNumber, row.error ?? "Invalid CSV row.");
    else await store.saveRow(message, row.rowNumber, row.data);
  }
}

export type ImportMessage = ImportEnvelope & {
  rows: ParsedImportRow[];
};
