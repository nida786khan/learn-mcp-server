import { readFile } from "node:fs/promises";

const token = process.env.WORKERS_AI_API_TOKEN;
if (!token) {
  console.log("WORKERS_AI_API_TOKEN is not set; using deterministic local embeddings.");
}

export function deterministicEmbed(text) {
  const output = Array.from({ length: 1024 }, (_, index) => {
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash + text.charCodeAt(i) * (i + index + 1)) % 997;
    return hash / 997;
  });
  return output;
}

const policies = JSON.parse(await readFile("evals/retrieval.json", "utf8"));
console.log(`Prepared ${policies.length} retrieval questions. Each embedding has 1,024 dimensions.`);
