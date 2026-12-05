import type { Pool, PoolClient } from "pg";

export type SalesRow = {
  orderId: string;
  customerId: string;
  productId: string;
  orderedAt: string;
  quantity: number;
  unitPrice: number;
};

export type ReportSummary = {
  reportId: string;
  orgId: string;
  userId: string;
  totalSales: number;
  orderCount: number;
  byMonth: Array<{ label: string; total: number }>;
  byProduct: Array<{ label: string; total: number }>;
  byCustomer: Array<{ label: string; total: number }>;
};
export type ReportState = { currentStep: string };

export function summarizeSales(params: { reportId: string; orgId: string; userId: string }, rows: SalesRow[]): ReportSummary {
  const orders = new Set<string>();
  const monthTotals = new Map<string, number>();
  const productTotals = new Map<string, number>();
  const customerTotals = new Map<string, number>();
  let totalSales = 0;
  for (const row of rows) {
    const total = row.quantity * row.unitPrice;
    totalSales += total;
    orders.add(row.orderId);
    const month = row.orderedAt.slice(0, 7);
    monthTotals.set(month, (monthTotals.get(month) ?? 0) + total);
    productTotals.set(row.productId, (productTotals.get(row.productId) ?? 0) + total);
    customerTotals.set(row.customerId, (customerTotals.get(row.customerId) ?? 0) + total);
  }
  const top = (values: Map<string, number>) => [...values]
    .map(([label, total]) => ({ label, total }))
    .sort((left, right) => right.total - left.total)
    .slice(0, 10);
  return {
    ...params,
    totalSales,
    orderCount: orders.size,
    byMonth: top(monthTotals).sort((left, right) => left.label.localeCompare(right.label)),
    byProduct: top(productTotals),
    byCustomer: top(customerTotals),
  };
}

export async function readSalesSummary(env: Env, params: { reportId: string; orgId: string; userId: string }): Promise<ReportSummary> {
  const { Pool: PoolConstructor } = await import("pg");
  const pool = new PoolConstructor({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
  const client: PoolClient = await pool.connect();
  const rows: SalesRow[] = [];
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [params.orgId]);
    let cursor: { orderedAt: string; orderId: string; lineNo: number } | undefined;
    while (true) {
      const page = await client.query<{
        order_id: string;
        customer_id: string;
        product_id: string;
        ordered_at: Date;
        line_no: number;
        quantity: number;
        unit_price: string;
      }>(
        `SELECT o.order_id, o.customer_id, i.product_id, o.ordered_at, i.line_no, i.quantity, i.unit_price
         FROM orders o
         JOIN order_items i USING (org_id, order_id)
         WHERE o.org_id = $1
           AND o.ordered_at >= now() - interval '1 year'
           AND ($2::timestamptz IS NULL OR (o.ordered_at, o.order_id, i.line_no) > ($2, $3, $4))
         ORDER BY o.ordered_at, o.order_id, i.line_no
         LIMIT 500`,
        [params.orgId, cursor?.orderedAt ?? null, cursor?.orderId ?? null, cursor?.lineNo ?? null],
      );
      if (page.rows.length === 0) break;
      for (const row of page.rows) {
        rows.push({
          orderId: row.order_id,
          customerId: row.customer_id,
          productId: row.product_id,
          orderedAt: row.ordered_at.toISOString(),
          quantity: row.quantity,
          unitPrice: Number(row.unit_price),
        });
      }
      const last = page.rows[page.rows.length - 1];
      cursor = { orderedAt: last.ordered_at.toISOString(), orderId: last.order_id, lineNo: last.line_no };
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
  return summarizeSales(params, rows);
}

export async function saveReport(
  env: Env,
  report: ReportSummary,
  approved = false,
  currentStep = "waiting_for_approval",
): Promise<void> {
  const { Pool: PoolConstructor } = await import("pg");
  const pool = new PoolConstructor({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [report.orgId]);
    await client.query(
      `INSERT INTO sales_reports (org_id, report_id, user_id, total_sales, order_count, summary, approved, published, current_step)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $7, $8)
       ON CONFLICT (org_id, report_id) DO UPDATE
       SET total_sales = EXCLUDED.total_sales, order_count = EXCLUDED.order_count,
           summary = EXCLUDED.summary, approved = EXCLUDED.approved, published = EXCLUDED.published,
           current_step = EXCLUDED.current_step, updated_at = now()`,
      [report.orgId, report.reportId, report.userId, report.totalSales, report.orderCount, JSON.stringify(report), approved, currentStep],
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

export async function getReportState(env: Env, orgId: string, reportId: string): Promise<ReportState | undefined> {
  const { Pool: PoolConstructor } = await import("pg");
  const pool = new PoolConstructor({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    const result = await client.query<{ current_step: string }>(
      "SELECT current_step FROM sales_reports WHERE org_id = $1 AND report_id = $2",
      [orgId, reportId],
    );
    await client.query("COMMIT");
    return result.rows[0] ? { currentStep: result.rows[0].current_step } : undefined;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
