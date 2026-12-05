import React from "react";
import { createRoot } from "react-dom/client";
import { connectWidget } from "./hostBridge";

function App() {
  const [rows, setRows] = React.useState<Array<{ label: string; total: number }>>([]);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    connectWidget("SalesChart", (result) => {
      const data = result.structuredContent as { rows?: Array<{ label: string; total: number }> } | undefined;
      if (Array.isArray(data?.rows)) setRows(data.rows);
    }, setError);
  }, []);
  return <main><h2>Sales</h2>{error && <p role="alert">{error}</p>}{rows.length ? rows.map((row) => <div key={row.label}><strong>{row.label}</strong><div style={{height:16,width:`${Math.min(100,row.total / Math.max(...rows.map((entry) => entry.total)) * 100)}%`,background:"#286c55"}}/><span>{row.total.toLocaleString()}</span></div>) : !error && <p>No sales data has been returned for this request.</p>}</main>;
}
createRoot(document.getElementById("root")!).render(<App />);
