import { readFile } from "node:fs/promises";

const cases = JSON.parse((await readFile(new URL("../evals/prompts.json", import.meta.url), "utf8")).replace(/^\uFEFF/, ""));
if (!Array.isArray(cases) || cases.length !== 25) throw new Error("Expected exactly 25 capstone intent-evaluation cases.");
const ids = new Set();
const allowedWidgets = new Set(["inventory-dashboard", "stock-table", "reorder-form", "purchase-order-card"]);
for (const item of cases) {
  if (!item.id || !item.prompt || !item.expectedTool || !allowedWidgets.has(item.expectedWidget)) {
    throw new Error("Each case needs an id, prompt, expected inventory tool and known widget.");
  }
  if (ids.has(item.id)) throw new Error(`Duplicate eval id: ${item.id}`);
  ids.add(item.id);
}
console.log(`Validated ${cases.length} inventory tool-and-screen evals. No model/API calls were made.`);
