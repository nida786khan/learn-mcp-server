import React from "react";
import { createRoot } from "react-dom/client";
import { connectWidget } from "./hostBridge";

function PurchaseOrderCard() {
  const [orders, setOrders] = React.useState<Array<{ purchaseOrderId: string; supplierName: string; status: string; lineCount: number; createdAt: string }>>([]);
  const [received, setReceived] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    connectWidget("PurchaseOrderCard", (result) => {
      const data = result.structuredContent as { orders?: typeof orders } | undefined;
      if (Array.isArray(data?.orders)) setOrders(data.orders);
      setReceived(true);
    }, setError);
  }, []);
  return <main><h2>Purchase orders</h2>{error && <p role="alert">{error}</p>}{!received && !error ? <p>Waiting for purchase-order data from the server…</p> : orders.length ? orders.map((order) => <article key={order.purchaseOrderId}><h3>{order.purchaseOrderId}</h3><p>Supplier: {order.supplierName}</p><p>{order.lineCount} line items · {new Date(order.createdAt).toLocaleString()}</p><strong>{order.status}</strong></article>) : received && !error ? <p>No purchase orders were returned.</p> : null}</main>;
}
createRoot(document.getElementById("root")!).render(<PurchaseOrderCard />);
