import React from "react";

export type Breakdown = { label: string; total: number };

export function BreakdownChart({ title, rows }: { title: string; rows: Breakdown[] }) {
  const maximum = Math.max(1, ...rows.map(({ total }) => total));
  return <section aria-label={title}><h3>{title}</h3>{rows.map(({ label, total }) =>
    <div className="bar-row" key={label}>
      <span>{label}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(100, total / maximum * 100)}%` }} /></div>
      <strong>{total.toLocaleString()}</strong>
    </div>)}</section>;
}
