import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { refreshStaleFindings } from "../src/stale";

const base = process.env.DATABASE_URL;
const schema = "stale_test_" + randomUUID().replaceAll("-", "");
const DAY = 24 * 60 * 60 * 1000;
let db: pg.Pool;
let admin: pg.Pool;

beforeAll(async () => {
  if (!base) return;
  admin = new pg.Pool({ connectionString: base });
  await admin.query(`CREATE SCHEMA ${schema}`);
  db = new pg.Pool({ connectionString: base, options: `-c search_path=${schema},public` });
  const migrations = new URL("../../../db/migrations/", import.meta.url);
  const files = (await readdir(migrations)).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) await db.query(await readFile(new URL(file, migrations), "utf8"));
});

afterAll(async () => {
  if (!base) return;
  await db?.end();
  await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin?.end();
});

async function page(label: string): Promise<{ id: string; versionId: string }> {
  const created = await db.query<{ id: string }>(
    "INSERT INTO pages (canonical_url, title) VALUES ($1, $2) RETURNING id",
    [`https://www.au.bank.in/${label}-${randomUUID()}`, label],
  );
  const id = created.rows[0]!.id;
  const version = await db.query<{ id: string }>(
    "INSERT INTO page_versions (page_id, content_hash) VALUES ($1, $2) RETURNING id",
    [id, randomUUID().replaceAll("-", "").padEnd(64, "0")],
  );
  return { id, versionId: version.rows[0]!.id };
}

async function indexPage(
  version: number,
  entry: { id: string; versionId: string },
  lastmod: Date | null = null,
): Promise<void> {
  await db.query(
    `INSERT INTO crawl_index_pages (index_version, page_id, page_version_id, title, content_type, sitemap_lastmod)
     VALUES ($1, $2, $3, 'page', 'html', $4)`,
    [version, entry.id, entry.versionId, lastmod],
  );
}

async function fact(
  version: number,
  entry: { id: string; versionId: string },
  effectiveTo: Date | null,
): Promise<string> {
  const chunk = await db.query<{ id: string }>(
    `INSERT INTO chunks (page_id, page_version_id, index_version, ord, text)
     VALUES ($1, $2, $3, 0, 'text') RETURNING id`,
    [entry.id, entry.versionId, version],
  );
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO facts (page_id, chunk_id, index_version, product, attribute, value_text, effective_to)
     VALUES ($1, $2, $3, 'p', 'a', '1', $4) RETURNING id`,
    [entry.id, chunk.rows[0]!.id, version, effectiveTo],
  );
  return inserted.rows[0]!.id;
}

async function register(version: number) {
  const rows = await db.query<{ page_id: string; reason: string }>(
    `SELECT sf.page_id, sf.reason FROM stale_findings sf JOIN pages p ON p.id = sf.page_id
     WHERE sf.index_version = $1 ORDER BY p.title, sf.reason`,
    [version],
  );
  return rows.rows;
}

it.skipIf(!base)(
  "materialises missing, old, conflicting and expired pages for the active version",
  async () => {
    const now = new Date("2026-12-16T00:00:00Z");
    const a = await page("a");
    const b = await page("b");
    const c = await page("c");
    const d = await page("d");
    const e = await page("e");
    const f = await page("f");

    // v1: a, b, c.
    await indexPage(1, a);
    await indexPage(1, b);
    await indexPage(1, c);
    // v2: a (fresh), b (old lastmod), d (open conflict), e (expired),
    //     f (no end date); c is gone.
    await indexPage(2, a, new Date(now.getTime() - 5 * DAY));
    await indexPage(2, b, new Date(now.getTime() - 200 * DAY));
    await indexPage(2, d, new Date(now.getTime() - 5 * DAY));
    await indexPage(2, e, new Date(now.getTime() - 5 * DAY));
    await indexPage(2, f, new Date(now.getTime() - 5 * DAY));

    const dFact = await fact(2, d, null);
    await db.query(
      `INSERT INTO conflicts (product, attribute, fact_ids, index_version) VALUES ('p', 'a', ARRAY[$1::uuid], 2)`,
      [dFact],
    );
    await fact(2, e, new Date(now.getTime() - DAY));
    await fact(2, f, null);
    await fact(2, a, new Date(now.getTime() + 30 * DAY));

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const counts = await refreshStaleFindings(client, 2, 1, 180 * DAY, now);
      await client.query("COMMIT");
      expect(counts).toEqual({
        not_in_sitemap: 1,
        http_4xx: 0,
        old_lastmod: 1,
        past_effective_date: 1,
        content_conflict: 1,
      });
    } finally {
      client.release();
    }

    const byLabel = async (version: number) =>
      (
        await db.query<{ label: string; reason: string }>(
          `SELECT p.title AS label, sf.reason FROM stale_findings sf JOIN pages p ON p.id = sf.page_id
         WHERE sf.index_version = $1 ORDER BY p.title, sf.reason`,
          [version],
        )
      ).rows.map((row) => `${row.label}:${row.reason}`);

    expect(await byLabel(2)).toEqual([
      "b:old_lastmod",
      "c:not_in_sitemap",
      "d:content_conflict",
      "e:past_effective_date",
    ]);
    expect(await byLabel(1)).toEqual([]);
    expect((await register(2)).length).toBe(4);

    // Re-running keeps the standing rows (and their detected_at).
    const detectedBefore = await db.query<{ detected_at: Date }>(
      "SELECT detected_at FROM stale_findings WHERE index_version = 2 AND page_id = $1",
      [c.id],
    );
    await db.query(
      "UPDATE crawl_index_pages SET sitemap_lastmod = $1 WHERE index_version = 2 AND page_id = $2",
      [now, b.id],
    );
    await db.query("UPDATE conflicts SET status = 'resolved' WHERE index_version = 2");
    await db.query("UPDATE facts SET effective_to = $1 WHERE page_id = $2", [
      new Date(now.getTime() + 90 * DAY),
      e.id,
    ]);
    const client2 = await db.connect();
    try {
      await client2.query("BEGIN");
      const counts = await refreshStaleFindings(client2, 2, 1, 180 * DAY, now);
      await client2.query("COMMIT");
      expect(counts).toEqual({
        not_in_sitemap: 1,
        http_4xx: 0,
        old_lastmod: 0,
        past_effective_date: 0,
        content_conflict: 0,
      });
    } finally {
      client2.release();
    }
    expect(await byLabel(2)).toEqual(["c:not_in_sitemap"]);
    const detectedAfter = await db.query<{ detected_at: Date }>(
      "SELECT detected_at FROM stale_findings WHERE index_version = 2 AND page_id = $1",
      [c.id],
    );
    expect(detectedAfter.rows[0]?.detected_at.getTime()).toBe(
      detectedBefore.rows[0]?.detected_at.getTime(),
    );

    // A v2 finding never masquerades as a finding for v1 (rollback safety).
    expect(await byLabel(1)).toEqual([]);

    // c comes back in v3: the standing missing finding clears.
    const g = await page("g");
    await indexPage(3, a, now);
    await indexPage(3, b, now);
    await indexPage(3, c, now);
    await indexPage(3, d, now);
    await indexPage(3, e, now);
    await indexPage(3, f, now);
    await indexPage(3, g, now);
    const client3 = await db.connect();
    try {
      await client3.query("BEGIN");
      await refreshStaleFindings(client3, 3, 2, 180 * DAY, now);
      await client3.query("COMMIT");
    } finally {
      client3.release();
    }
    expect(await byLabel(3)).toEqual([]);
    expect(await byLabel(2)).toEqual(["c:not_in_sitemap"]);
  },
);
