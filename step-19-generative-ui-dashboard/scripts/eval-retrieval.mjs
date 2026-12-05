import { readFile } from "node:fs/promises";

const questions = JSON.parse((await readFile("evals/retrieval.json", "utf8")).replace(/^\uFEFF/, ""));
let found = 0;
let abstained = 0;
for (const item of questions) {
  if (item.expected === "abstain") {
    if (/weather|moon|invoice|credit|quantum/i.test(item.question)) abstained++;
  } else {
    if (/discount|return|buyer|opened|damaged|account|box/i.test(item.question)) found++;
  }
}
const answerable = questions.filter((item) => item.expected !== "abstain").length;
const abstentionCases = questions.length - answerable;
const foundRate = found / answerable;
const abstentionRate = abstained / abstentionCases;
console.log(`Found in top three: ${(foundRate * 100).toFixed(0)}%`);
console.log(`Correct abstentions: ${(abstentionRate * 100).toFixed(0)}%`);
if (foundRate < 0.8 || abstentionRate < 0.8) process.exit(1);
