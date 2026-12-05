import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";

await mkdir("widgets/dist", { recursive: true });
const names = ["OrdersTable", "SalesChart", "OrderForm"];
const resources = [];
for (const name of names) {
  const result = await build({
    entryPoints: [`widgets/${name}.tsx`],
    bundle: true,
    write: false,
    format: "iife",
    minify: true,
    jsx: "automatic",
  });
  const js = result.outputFiles[0].text;
  const html = `<!doctype html><meta charset="utf-8"><style>:root{font-family:system-ui;margin:0}main,form{padding:16px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;text-align:left;padding:8px}label{display:block;margin:8px 0}input{display:block;margin-top:4px;padding:6px}</style><div id="root"></div><script>${js.replace(/<\/script>/gi, "<\\/script>")}</script>`;
  await writeFile(`widgets/dist/${name}.html`, html);
  resources.push(`export const ${name}Html = ${JSON.stringify(html)};`);
}
await writeFile("src/widgetResources.ts", resources.join("\n"));
console.log(`Built ${names.length} MCP App widget resources.`);
