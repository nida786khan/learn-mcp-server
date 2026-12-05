import React from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [rows, setRows] = React.useState<Array<{ label: string; total: number }>>([{ label: "2026-12", total: 223000 }]);
  return <main><h2>Sales</h2>{rows.map((row) => <div key={row.label}><strong>{row.label}</strong><div style={{height:16,width:`${Math.min(100,row.total/3000)}%`,background:"#2563eb"}}/><span>{row.total}</span></div>)}</main>;
}
createRoot(document.getElementById("root")!).render(<App />);
