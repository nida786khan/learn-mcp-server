import React from "react";
import { createRoot } from "react-dom/client";
import { connectWidget } from "./hostBridge";

function App() {
  const [rows, setRows] = React.useState<Array<{ orderId: string; customer: string; total: number }>>([]);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    connectWidget("OrdersTable", (result) => {
      const data = result.structuredContent as { rows?: Array<{ orderId: string; customer: string; total: number }> } | undefined;
      if (Array.isArray(data?.rows)) setRows(data.rows);
    }, setError);
  }, []);
  return <main><h2>Orders</h2>{error && <p role="alert">{error}</p>}{rows.length ? <table><thead><tr><th>Order</th><th>Customer</th><th>Total</th></tr></thead><tbody>{rows.map((row) => <tr key={row.orderId}><td>{row.orderId}</td><td>{row.customer}</td><td>{row.total.toLocaleString()}</td></tr>)}</tbody></table> : !error && <p>No order data has been returned for this request.</p>}</main>;
}
createRoot(document.getElementById("root")!).render(<App />);
