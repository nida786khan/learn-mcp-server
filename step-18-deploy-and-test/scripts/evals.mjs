import { readFile } from "node:fs/promises";

const cases = JSON.parse((await readFile(new URL("../evals/prompts.json", import.meta.url), "utf8")).replace(/^\uFEFF/, ""));
if (!Array.isArray(cases) || cases.length !== 30) throw new Error("Expected exactly 30 prompt cases.");
const ids = new Set();
for (const item of cases) {
  if (!item.id || !item.prompt || !item.expectedTool || !("expectedWidget" in item)) {
    throw new Error("Every eval needs an id, prompt, expected tool and expected widget.");
  }
  if (ids.has(item.id)) throw new Error(`Duplicate eval id: ${item.id}`);
  ids.add(item.id);
}
console.log(`Validated ${cases.length} tool-choice eval cases. No model/API calls were made.`);
if (!process.env.ANTHROPIC_API_KEY) {
  console.log("Set ANTHROPIC_API_KEY and implement staging connectivity to run a live model eval; no API key is required for this fixture check.");
}
