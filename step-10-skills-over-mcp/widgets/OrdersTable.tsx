import React from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [rows, setRows] = React.useState<Array<{ orderId: string; customer: string; total: number }>>([]);
  React.useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.structuredContent?.rows) setRows(detail.structuredContent.rows);
    };
    window.addEventListener("toolresult", handler as EventListener);
    setRows([
      { orderId: "ord-1001", customer: "Karachi Foods", total: 125000 },
      { orderId: "ord-1002", customer: "Lahore Retail", total: 98000 },
    ]);
    return () => window.removeEventListener("toolresult", handler as EventListener);
  }, []);
  return <main><h2>Orders</h2><table><thead><tr><th>Order</th><th>Customer</th><th>Total</th></tr></thead><tbody>{rows.map((row) => <tr key={row.orderId}><td>{row.orderId}</td><td>{row.customer}</td><td>{row.total}</td></tr>)}</tbody></table></main>;
}
createRoot(document.getElementById("root")!).render(<App />);
