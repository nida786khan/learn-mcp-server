import { readFile, readdir } from "node:fs/promises";
import pg from "pg";

try {
  const localEnv = await readFile(".env", "utf8");
  const databaseUrl = localEnv.split(/\r?\n/).find((line) => line.startsWith("DATABASE_URL="));
  if (databaseUrl && !process.env.DATABASE_URL) {
    process.env.DATABASE_URL = databaseUrl.slice("DATABASE_URL=".length).trim().replace(/^['"]|['"]$/g, "");
  }
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is required for migrations.");
  process.exit(1);
}
const client = new pg.Client({ connectionString });
await client.connect();
await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
try {
  const files = (await readdir("db/migrations")).filter((name) => name.endsWith(".sql")).sort();
  for (const file of files) {
    const applied = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file]);
    if (applied.rowCount) continue;
    await client.query("BEGIN");
    try {
      await client.query(await readFile(`db/migrations/${file}`, "utf8"));
      await client.query("INSERT INTO schema_migrations(name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`Applied ${file}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }
} finally {
  await client.end();
}
