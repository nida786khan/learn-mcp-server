import React from "react";
import { createRoot } from "react-dom/client";
import { BreakdownChart } from "./components/BreakdownChart";
import { MetricCard } from "./components/MetricCard";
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
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return <main><h2>Sales performance</h2>{error && <p role="alert">{error}</p>}{rows.length ? <><div className="metric-grid"><MetricCard label="Total sales" value={total.toLocaleString()} detail="Returned by this server call" /><MetricCard label="Groups" value={String(rows.length)} detail="Returned rows" /></div><BreakdownChart title="Sales breakdown" rows={rows} /></> : !error && <p>No sales data has been returned for this request.</p>}</main>;
}
createRoot(document.getElementById("root")!).render(<App />);
