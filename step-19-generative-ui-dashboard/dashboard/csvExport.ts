import { buildCsv } from "../src/csv";

export { buildCsv, escapeCsvCell } from "../src/csv";

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>,
): { ok: true; rowCount: number } | { ok: false; error: string } {
  if (!rows.length) {
    return { ok: false, error: "There are no matching records to export." };
  }
  try {
    const csv = `\uFEFF${buildCsv(headers, rows)}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
    link.style.display = "none";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, rowCount: rows.length };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to generate CSV file.",
    };
  }
}
