import "dotenv/config";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const seedDir = path.join(root, "db", "seed");

const connectionString = process.env.DATABASE_URL ?? "postgres://sahaj:sahaj@localhost:5432/sahaj";

const { Client } = pg;
const client = new Client({ connectionString });

try {
  await client.connect();
  const files = (await readdir(seedDir)).filter((file) => file.endsWith(".sql")).sort();

  for (const file of files) {
    const sql = await readFile(path.join(seedDir, file), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("COMMIT");
      console.log(`✓ seeded ${file}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }

  // A deployment must not run on the demo key. When SAHAJ_SITE_KEY is set, mint
  // it with the exact origins the deploy lists; the seed stays idempotent.
  const siteKey = process.env.SAHAJ_SITE_KEY?.trim();
  if (siteKey) {
    const origins = (process.env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (origins.length === 0) {
      throw new Error("SAHAJ_SITE_KEY is set but ALLOWED_ORIGINS is empty");
    }
    await client.query(
      `INSERT INTO site_keys (key_hash, name, allowed_origins, config_version_id)
       SELECT encode(digest($1, 'sha256'), 'hex'), $2, $3, id
       FROM config_versions
       WHERE version = 1
       ON CONFLICT (key_hash) DO UPDATE
       SET name = EXCLUDED.name, allowed_origins = EXCLUDED.allowed_origins`,
      [siteKey, "Deployment key", origins],
    );
    console.log("✓ deployment site key synced");
  }

  console.log("Seed complete.");
} finally {
  await client.end();
}
