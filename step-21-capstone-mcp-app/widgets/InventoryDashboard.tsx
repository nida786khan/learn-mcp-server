import React from "react";
import { createRoot } from "react-dom/client";
import { MetricCard } from "./components/MetricCard";
import { connectWidget } from "./hostBridge";

function InventoryDashboard() {
  const [items, setItems] = React.useState<Array<{ sku: string; name: string; quantityOnHand: number; reorderPoint: number; supplierName: string | null }>>([]);
  const [received, setReceived] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    connectWidget("InventoryDashboard", (result) => {
      const data = result.structuredContent as { items?: typeof items } | undefined;
      if (Array.isArray(data?.items)) setItems(data.items);
      setReceived(true);
    }, setError);
  }, []);
  const low = items.filter((item) => item.quantityOnHand <= item.reorderPoint).length;
  return <main><h2>Inventory health</h2>{error && <p role="alert">{error}</p>}{received ? <>
    <div className="metric-grid">
      <MetricCard label="Products returned" value={String(items.length)} detail="From this server response" />
      <MetricCard label="Need reorder" value={String(low)} detail="At or below reorder point" />
    </div>{items.length ? <ul>{items.map((item) => <li key={item.sku}>{item.name}: {item.quantityOnHand} on hand (reorder at {item.reorderPoint})</li>)}</ul> : <p>No inventory items were returned.</p>}
  </> : !error && <p>Waiting for live inventory data from the server…</p>}</main>;
}
createRoot(document.getElementById("root")!).render(<InventoryDashboard />);
