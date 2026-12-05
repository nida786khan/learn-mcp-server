import { mkdir } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("public", { recursive: true });
await build({
  entryPoints: ["dashboard/app.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: "public/dashboard.js",
  logLevel: "info",
});
