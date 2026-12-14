import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importContentArchive, openContentArchive } from "../src/archive";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { runCrawlQueueOnce, type CrawlConfig } from "../src/crawl";

const base = process.env.DATABASE_URL;
const run = it.skipIf(!base);
const root = "https://www.au.bank.in";
const schema = "crawl_test_" + randomUUID().replaceAll("-", "");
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

function makePdf() {
  const stream = "BT /F1 12 Tf 20 90 Td (Service charges are listed here.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let data = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = data.length;
    data += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = data.length;
  data += `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  data += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return data;
}

run(
  "publishes a complete generation, reuses unchanged embeddings and preserves the pointer on failure",
  async () => {
    let regime = "original";
    let embedded = 0;
    const fetcher: typeof fetch = async (input) => {
      const url = new URL(String(input));
      switch (url.pathname) {
        case "/robots.txt":
          return new Response("User-agent: *\nDisallow: /hidden");
        case "/sitemap.xml": {
          const paths =
            regime === "changed"
              ? ["/savings", "/alias"]
              : ["/savings", "/duplicate", "/alias", "/hidden"];
          return new Response(
            `<urlset>${paths.map((path) => `<url><loc>${root}${path}</loc></url>`).join("")}</urlset>`,
          );
        }
        case "/alias":
          return new Response(null, { status: 301, headers: { location: "/savings" } });
        case "/fees.pdf":
          return new Response(makePdf(), { headers: { "content-type": "application/pdf" } });
        case "/savings":
        case "/duplicate":
          return regime === "failed"
            ? new Response(null, { status: 503 })
            : new Response(
                `<title>Savings account</title><main><h1 id="terms">Terms</h1><p>${regime} savings deposit terms.</p><a href="/fees.pdf">Fees</a></main>`,
                { headers: { "content-type": "text/html" } },
              );
        default:
          throw new Error(`Unexpected fetch: ${url.pathname}`);
      }
    };

    const config: CrawlConfig = {
      hosts: ["www.au.bank.in"],
      sitemaps: [`${root}/sitemap.xml`],
      maxPages: 50,
      requestIntervalMs: 0,
      embeddingModel: "fixture",
      fetcher,
      embed: async (inputs) => {
        embedded += inputs.length;
        return inputs.map(() => Array.from({ length: 1024 }, (_, index) => Number(index === 0)));
      },
    };

    const attempt = async () => {
      const added = await db.query<{ id: string }>(
        "INSERT INTO crawl_runs (index_version, trigger_type) VALUES (0, 'manual') RETURNING id",
      );
      expect(await runCrawlQueueOnce(db, config)).toBe(true);
      const id = added.rows[0]!.id;
      return (
        await db.query(
          `SELECT crawl_runs.*, active_index_version, previous_index_version FROM crawl_runs CROSS JOIN index_state WHERE crawl_runs.id = $1`,
          [id],
        )
      ).rows[0]!;
    };

    const first = await attempt();
    expect(first).toMatchObject({
      status: "succeeded",
      pages_seen: 4,
      pages_indexed: 2,
      pages_duplicate: 1,
      chunks_written: 2,
      pages_changed: 3,
    });
    expect(first.active_index_version).toBe(first.index_version);
    expect(embedded).toBe(2);
    const pdf = await db.query(
      "SELECT anchor, text FROM chunks WHERE index_version = $1 AND anchor = 'page=1'",
      [first.index_version],
    );
    expect(pdf.rows[0]?.text).toContain("Service charges");

    const second = await attempt();
    expect(second).toMatchObject({
      status: "succeeded",
      pages_unchanged: 3,
      previous_index_version: first.index_version,
    });
    expect(embedded).toBe(2);

    regime = "changed";
    const third = await attempt();
    expect(third).toMatchObject({
      status: "succeeded",
      pages_changed: 1,
      previous_index_version: second.index_version,
    });
    expect(
      (
        await db.query("SELECT kind FROM crawl_findings WHERE run_id = $1 ORDER BY kind", [
          third.id,
        ])
      ).rows,
    ).toEqual([{ kind: "not_in_sitemap" }, { kind: "redirect" }]);
    expect(embedded).toBe(3);

    regime = "failed";
    const last = await attempt();
    expect(last).toMatchObject({ status: "partial", active_index_version: third.index_version });
  },
);

it.skipIf(!base || process.env.CRAWL_SCALE_TEST !== "1")(
  "indexes and publishes exactly 3,000 distinct fixture pages",
  async () => {
    const count = 3_000;
    const paths = Array.from({ length: count }, (_, index) => `/scale/${index}`);
    const sitemap = `<urlset>${paths.map((path) => `<url><loc>${root}${path}</loc></url>`).join("")}</urlset>`;
    const result = await db.query<{ id: string }>(
      "INSERT INTO crawl_runs (index_version, trigger_type) VALUES (0, 'manual') RETURNING id",
    );
    const runId = result.rows[0]!.id;
    const fetcher: typeof fetch = async (target) => {
      const url = new URL(String(target));
      if (url.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /");
      if (url.pathname === "/scale.xml") return new Response(sitemap);
      if (!url.pathname.startsWith("/scale/")) throw new Error("Unexpected fixture URL");
      const page = url.pathname.substring("/scale/".length);
      return new Response(
        `<title>Fixture ${page}</title><main><p>Public fixture page ${page} contains searchable text.</p></main>`,
        { headers: { "content-type": "text/html" } },
      );
    };
    await runCrawlQueueOnce(db, {
      hosts: ["www.au.bank.in"],
      sitemaps: [`${root}/scale.xml`],
      maxPages: count,
      requestIntervalMs: 0,
      embeddingModel: "scale-fixture",
      fetcher,
      embed: async (items) =>
        items.map((item) => {
          const page = Number(item.match(/Fixture (\d+)/u)?.[1] ?? 0);
          return Array.from({ length: 1024 }, (_, index) =>
            Number(index === page % 1024 || index === Math.floor(page / 1024)),
          );
        }),
    });
    const { rows } = await db.query(
      `SELECT status, pages_seen, pages_indexed, chunks_written, index_version, active_index_version
       FROM crawl_runs CROSS JOIN index_state WHERE crawl_runs.id = $1`,
      [runId],
    );
    expect(rows[0]).toMatchObject({
      status: "succeeded",
      pages_seen: count,
      pages_indexed: count,
      chunks_written: count,
    });
    expect(rows[0]?.active_index_version).toBe(rows[0]?.index_version);
  },
  120_000,
);

run(
  "imports an approved HTML and PDF archive with its original AU URL and capture time",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "sahaj-archive-"));
    const capturedAt = "2026-12-01T00:00:00.000Z";
    try {
      await writeFile(
        join(dir, "manifest.json"),
        JSON.stringify({
          version: 1,
          label: "Approved fixture",
          capturedAt,
          pages: [
            { url: `${root}/archive-html`, file: "page.html", type: "html" },
            { url: `${root}/archive-pdf`, file: "page.pdf", type: "pdf" },
          ],
        }),
      );
      await writeFile(
        join(dir, "page.html"),
        "<title>Archive</title><main><p>Imported text.</p><a href='/missing.pdf'>Unavailable in export</a></main>",
      );
      await writeFile(join(dir, "page.pdf"), makePdf());
      const archive = await openContentArchive(dir, 10);
      const result = await importContentArchive(
        db,
        {
          hosts: ["www.au.bank.in"],
          sitemaps: [],
          maxPages: 10,
          requestIntervalMs: 0,
          embeddingModel: "archive-fixture",
          fetcher: async () => {
            throw new Error("Network must not be called for an archive");
          },
          embed: async (items) =>
            items.map(() => Array.from({ length: 1024 }, (_, i) => Number(i === 0))),
        },
        archive,
      );
      expect(result).toMatchObject({ status: "succeeded", pages_seen: 2, pages_indexed: 2 });
      const { rows } = await db.query(
        `SELECT p.canonical_url, ip.verified_at, r.source, ip.content_type
        FROM crawl_index_pages ip JOIN pages p ON p.id = ip.page_id
        JOIN crawl_runs r ON r.index_version = ip.index_version WHERE r.id = $1 ORDER BY ip.content_type`,
        [result.id],
      );
      expect(rows).toEqual([
        {
          canonical_url: `${root}/archive-html`,
          verified_at: new Date(capturedAt),
          source: "archive",
          content_type: "html",
        },
        {
          canonical_url: `${root}/archive-pdf`,
          verified_at: new Date(capturedAt),
          source: "archive",
          content_type: "pdf",
        },
      ]);
      await writeFile(
        join(dir, "manifest.json"),
        JSON.stringify({
          version: 1,
          label: "Invalid fixture",
          capturedAt,
          pages: [{ url: `${root}/archive-html`, file: "../outside.html", type: "html" }],
        }),
      );
      const invalid = await openContentArchive(dir, 10);
      await expect(invalid.fetcher(`${root}/archive-html`)).rejects.toThrow("inside the bundle");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
