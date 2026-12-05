import { describe, expect, it } from "vitest";
import { summarizeSales } from "../src/reportStore";

describe("sales report aggregation", () => {
  it("summarizes paged sales by month, product and customer", () => {
    const report = summarizeSales(
      { reportId: "org-a:report-1", orgId: "org-a", userId: "user-a" },
      [
        { orderId: "o1", customerId: "c1", productId: "p1", orderedAt: "2026-11-15T00:00:00.000Z", quantity: 2, unitPrice: 3.5 },
        { orderId: "o1", customerId: "c1", productId: "p2", orderedAt: "2026-11-15T00:00:00.000Z", quantity: 1, unitPrice: 4 },
        { orderId: "o2", customerId: "c2", productId: "p1", orderedAt: "2026-12-01T00:00:00.000Z", quantity: 3, unitPrice: 2 },
      ],
    );

    expect(report).toMatchObject({
      totalSales: 17,
      orderCount: 2,
      byMonth: [{ label: "2026-11", total: 11 }, { label: "2026-12", total: 6 }],
      byProduct: [{ label: "p1", total: 13 }, { label: "p2", total: 4 }],
      byCustomer: [{ label: "c1", total: 11 }, { label: "c2", total: 6 }],
    });
  });
});
