import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const require = createRequire(import.meta.url);
await mkdir("widgets/dist", { recursive: true });
const extAppsBundle = (await readFile(require.resolve("@modelcontextprotocol/ext-apps/app-with-deps"), "utf8"))
  .replace(/export\{([^}]+)\};?\s*$/, (_match, body) =>
    "globalThis.ExtApps={" + body.split(",").map((part) => {
      const [local, exported] = part.split(" as ").map((value) => value.trim());
      return `${exported ?? local}:${local}`;
    }).join(",") + "};",
  );
const inlineScript = (source) => source.replaceAll("</script", "<\\/script");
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
  const html = `<!doctype html><meta charset="utf-8"><style>:root{font-family:system-ui;margin:0;color-scheme:light dark}main,form{padding:16px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;text-align:left;padding:8px}label{display:block;margin:8px 0}input{display:block;margin-top:4px;padding:6px}.metric-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}.metric-card{display:grid;gap:6px;border:1px solid #8885;border-radius:10px;padding:12px}.metric-card strong{font-size:1.35rem}.metric-card small{opacity:.7}.bar-row{display:grid;grid-template-columns:100px 1fr auto;gap:8px;align-items:center;margin:10px 0}.bar-track{height:12px;background:#8883;border-radius:8px;overflow:hidden}.bar-fill{height:100%;background:#2563eb}</style><div id="root"></div><script>${inlineScript(extAppsBundle)}</script><script>${inlineScript(js)}</script>`;
  await writeFile(`widgets/dist/${name}.html`, html);
  resources.push(`export const ${name}Html = ${JSON.stringify(html)};`);
}
await writeFile("src/widgetResources.ts", resources.join("\n"));
console.log(`Built ${names.length} MCP App widget resources.`);
