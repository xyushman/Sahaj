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

  console.log("Seed complete.");
} finally {
  await client.end();
}
