import React from "react";

export type OrderRow = { orderId: string; customerName: string; total: number; orderedAt: string };

export function OrdersTable({ rows }: { rows: OrderRow[] }) {
  return <table><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Date</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.orderId}><td>{row.orderId}</td><td>{row.customerName}</td>
      <td>{row.total.toLocaleString()}</td><td>{row.orderedAt}</td></tr>)}</tbody></table>;
}
