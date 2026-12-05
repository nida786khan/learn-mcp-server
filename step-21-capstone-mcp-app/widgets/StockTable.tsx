import React from "react";
import { createRoot } from "react-dom/client";
import { connectWidget } from "./hostBridge";

function StockTable() {
  const [rows, setRows] = React.useState<Array<{ sku: string; name: string; quantityOnHand: number; reorderPoint: number; supplierName: string | null }>>([]);
  const [received, setReceived] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    connectWidget("StockTable", (result) => {
      const data = result.structuredContent as { items?: typeof rows } | undefined;
      if (Array.isArray(data?.items)) setRows(data.items);
      setReceived(true);
    }, setError);
  }, []);
  return <main><h2>Stock table</h2>{error && <p role="alert">{error}</p>}{!received && !error ? <p>Waiting for live inventory data from the server…</p> : rows.length ? <table><thead><tr><th>SKU</th><th>Product</th><th>On hand</th><th>Reorder point</th><th>Supplier</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.sku}><td>{row.sku}</td><td>{row.name}</td><td>{row.quantityOnHand}</td><td>{row.reorderPoint}</td><td>{row.supplierName ?? "Not listed"}</td></tr>)}</tbody></table> : received && !error ? <p>No inventory items were returned.</p> : null}</main>;
}
createRoot(document.getElementById("root")!).render(<StockTable />);
