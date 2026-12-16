import "dotenv/config";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const migrationsDir = path.join(root, "db", "migrations");

const connectionString = process.env.DATABASE_URL ?? "postgres://sahaj:sahaj@localhost:5432/sahaj";

const { Client } = pg;
const client = new Client({ connectionString });
let lockAcquired = false;

try {
  await client.connect();
  // The one-shot production migrate service gates API/worker startup, and an
  // advisory lock keeps concurrent manual runs single-writer so DDL never races.
  await client.query("SELECT pg_advisory_lock(hashtext('sahaj_schema_migrations'))");
  lockAcquired = true;
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const files = (await readdir(migrationsDir)).filter((file) => file.endsWith(".sql")).sort();

  for (const file of files) {
    const { rowCount } = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [
      file,
    ]);
    if (rowCount) {
      console.log(`↷ ${file} (already applied)`);
      continue;
    }

    const sql = await readFile(path.join(migrationsDir, file), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`✓ ${file}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }

  console.log("Migrations complete.");
} finally {
  if (lockAcquired) {
    await client
      .query("SELECT pg_advisory_unlock(hashtext('sahaj_schema_migrations'))")
      .catch(() => {});
  }
  await client.end();
}
