#!/usr/bin/env node
/**
 * End-to-end proof of the live content path, using a local fixture origin
 * because AU's edge answers automated clients with 403 (see README).
 *
 *   fixture site → sitemap discovery → robots → fetch → extract → embed
 *   → publish a new index version → flip the pointer → API answers from it
 *   → the answer cites the crawled URL → the curated index is restored
 *
 * Every step is the production code path: the real worker, the real crawler,
 * the real Postgres index, the real API. Only the origin is local.
 *
 *   node scripts/prove-crawl.mjs
 *
 * Requires Postgres from `docker compose up -d` and a free port 8090.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";
import { startFixtureSite } from "../apps/worker/fixtures/site.mjs";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sahaj:sahaj@localhost:5432/sahaj";
const API_PORT = 8090;
const SAVINGS_PATH = "/savings-account.html";
const BALANCE = 3100;

const report = [];
function step(n, total, label, detail = "") {
  const line = `[${n}/${total}] ${label}${detail ? `  ${detail}` : ""}`;
  console.log(line);
  report.push(`${label} ${detail}`.trim());
}
function fail(message) {
  console.error(`\nFAIL  ${message}`);
  process.exitCode = 1;
  throw new Error(message);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });
let site;
let api;
let publishedVersion = null;

try {
  /* ── 1. fixture origin ─────────────────────────────────────────────────── */
  site = await startFixtureSite(0);
  step(1, 7, "fixture origin", site.origin);

  /* ── 2. queue a crawl the way the admin console does ──────────────────── */
  const before = await pool.query(
    "SELECT active_index_version AS v FROM index_state WHERE id = 1",
  );
  const baseVersion = before.rows[0].v;
  const queued = await pool.query(
    `INSERT INTO crawl_runs (index_version, trigger_type, triggered_by, mode, status, source)
     VALUES (0, 'manual', 'prove-crawl', 'full', 'queued', 'live')
     RETURNING id`,
  );
  const runId = queued.rows[0].id;
  step(2, 7, "crawl queued", `run ${runId.slice(0, 8)} full, base index v${baseVersion}`);

  /* ── 3. run the real worker once ──────────────────────────────────────── */
  const worker = await run(
    process.execPath,
    ["--import", "tsx", "apps/worker/src/index.ts", "--once"],
    {
      CRAWL_SITEMAPS: site.sitemap,
      CRAWL_HOSTS: "127.0.0.1",
      CRAWL_ALLOW_INSECURE: "1",
      CRAWL_MAX_PAGES: "20",
      // 500 ms is the worker's enforced floor; the fixture is local so the run
      // is quick anyway.
      CRAWL_REQUEST_INTERVAL_MS: "500",
      DATABASE_URL,
      LOG_LEVEL: "warn",
    },
    120_000,
  );

  const runRow = (
    await pool.query(
      `SELECT status, index_version, pages_indexed, pages_failed, error_summary
         FROM crawl_runs WHERE id = $1`,
      [runId],
    )
  ).rows[0];
  if (!runRow) fail("crawl run row disappeared");
  if (runRow.status !== "succeeded") {
    const findings = await pool.query(
      "SELECT url, kind, detail FROM crawl_findings WHERE run_id = $1 LIMIT 8",
      [runId],
    );
    console.error(worker.stderr.slice(-2000));
    fail(
      `crawl status ${runRow.status}: ${runRow.error_summary ?? "no error text"}\n` +
        findings.rows.map((row) => `  ${row.kind} ${row.url} ${row.detail ?? ""}`).join("\n"),
    );
  }
  const version = runRow.index_version;
  publishedVersion = version;
  step(
    3,
    7,
    "worker crawled and published",
    `index v${version}, ${runRow.pages_indexed} pages indexed, ${runRow.pages_failed} failed`,
  );

  /* ── 4. what actually landed ──────────────────────────────────────────── */
  const active = (
    await pool.query("SELECT active_index_version AS v FROM index_state WHERE id = 1")
  ).rows[0].v;
  if (active !== version) fail(`pointer is v${active}, expected v${version}`);

  const pages = await pool.query(
    `SELECT p.canonical_url AS url
       FROM crawl_index_pages c JOIN pages p ON p.id = c.page_id
      WHERE c.index_version = $1 ORDER BY 1`,
    [version],
  );
  const chunks = await pool.query(
    "SELECT count(*)::int AS n FROM chunks WHERE index_version = $1",
    [version],
  );
  const facts = await pool.query(
    "SELECT count(*)::int AS n FROM facts WHERE index_version = $1",
    [version],
  );
  const urls = pages.rows.map((row) => row.url);
  const savingsIndexed = urls.some((url) => url.endsWith(SAVINGS_PATH));
  const strayIndexed = urls.some((url) => url.endsWith("/branch-locker.html"));
  const redirect = await pool.query(
    "SELECT detail FROM crawl_findings WHERE run_id = $1 AND kind = 'redirect' LIMIT 1",
    [runId],
  );

  if (!savingsIndexed) fail("sitemap URL was not indexed");
  if (strayIndexed) fail("a page absent from the sitemap was indexed anyway");
  if (!redirect.rowCount) fail("the redirect in the sitemap was not recorded");
  if (chunks.rows[0].n === 0) fail("no chunks in the new version");
  step(
    4,
    7,
    "index contents",
    `${urls.length} pages, ${chunks.rows[0].n} chunks, ${facts.rows[0].n} facts; ` +
      `redirect followed, unlisted page excluded`,
  );

  /* ── 5. review gate ───────────────────────────────────────────────────── */
  // Crawled facts arrive as `needs_review` on purpose: an unreviewed number
  // must not reach a customer. The proof performs the reviewer's action
  // explicitly so the gate is visible rather than skipped.
  const reviewed = await pool.query(
    `UPDATE facts SET status = 'ok', reviewed_by = 'prove-crawl', reviewed_at = now()
      WHERE index_version = $1 AND status = 'needs_review' AND value_num = $2`,
    [version, BALANCE],
  );
  step(5, 7, "review gate", `${reviewed.rowCount} fact(s) promoted needs_review → ok`);

  /* ── 6. answer from the crawled index ─────────────────────────────────── */
  api = spawn(process.execPath, ["--import", "tsx", "apps/api/src/index.ts"], {
    env: {
      ...process.env,
      PORT: String(API_PORT),
      HOST: "127.0.0.1",
      DATABASE_URL,
      OFFICIAL_HOSTS: "127.0.0.1",
      RATE_LIMIT_ENABLED: "false",
      ANSWER_CACHE_ENABLED: "false",
      LOG_LEVEL: "warn",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const apiErrors = [];
  api.stderr.on("data", (data) => apiErrors.push(data.toString()));

  const base = `http://127.0.0.1:${API_PORT}`;
  let healthy = false;
  for (let i = 0; i < 60 && !healthy; i += 1) {
    await sleep(500);
    try {
      healthy = (await fetch(`${base}/v1/health`)).ok;
    } catch {
      /* not listening yet */
    }
  }
  if (!healthy) {
    console.error(apiErrors.join("").slice(-2000));
    fail("API did not become healthy");
  }

  const health = await (await fetch(`${base}/v1/health`)).json();
  if (health.indexVersion !== version) {
    fail(`API reports index v${health.indexVersion}, expected v${version}`);
  }
  if (health.deps.db !== "ok") fail(`API reports db=${health.deps.db}`);

  const session = await (
    await fetch(`${base}/v1/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-sahaj-key": "dev-site-key" },
      body: JSON.stringify({ lang: "en", pageUrl: site.origin }),
    })
  ).json();

  const sse = await (
    await fetch(`${base}/v1/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
        "x-session-token": session.token,
      },
      body: JSON.stringify({
        sessionId: session.sessionId,
        message: "What is the minimum average monthly balance for a savings account?",
        lang: "en",
      }),
    })
  ).text();

  const events = sse
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const name = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      return { name, data: data ? JSON.parse(data) : null };
    });
  const done = events.find((event) => event.name === "done")?.data;
  const citations = events.find((event) => event.name === "citations")?.data ?? [];
  const factsEvent = events.find((event) => event.name === "facts")?.data ?? [];
  const text = events
    .filter((event) => event.name === "segment")
    .map((event) => event.data?.text ?? "")
    .join(" ");

  if (!done) fail("no done event in the stream");
  if (done.verdict !== "answered") fail(`verdict ${done.verdict}, expected answered`);
  if (!text.includes("3,100")) fail(`answer did not carry the crawled number: ${text.slice(0, 200)}`);
  if (!citations.some((citation) => citation.url?.endsWith(SAVINGS_PATH))) {
    fail(`answer did not cite ${SAVINGS_PATH}: ${JSON.stringify(citations.map((c) => c.url))}`);
  }
  if (citations.some((citation) => String(citation.url).includes("au.bank.in"))) {
    fail("answer cited the curated AU corpus while the fixture index was active");
  }
  step(
    6,
    7,
    "answer served from the crawled index",
    `verdict ${done.verdict}, cites ${citations.map((c) => c.url.replace(site.origin, "")).join(", ")}`,
  );
  step(
    6,
    7,
    "typed fact chip",
    factsEvent.length
      ? factsEvent.map((fact) => `${fact.label} ${fact.value}`).join("; ")
      : "none",
  );

  /* ── 7. restore ───────────────────────────────────────────────────────── */
  const restored = await fetch(`${base}/v1/admin/reindex`, {
    method: "POST",
    headers: { "x-admin-token": "dev-admin-token" },
  });
  if (!restored.ok) fail(`reindex failed with HTTP ${restored.status}`);
  const restoredBody = await restored.json();
  if (!restoredBody.mode || !Number.isInteger(restoredBody.indexVersion)) {
    fail(`reindex returned no usable report: ${JSON.stringify(restoredBody)}`);
  }
  if (restoredBody.mode !== "postgres") {
    fail(`reindex did not use Postgres: mode=${restoredBody.mode}`);
  }
  step(
    7,
    7,
    "curated index restored",
    `active v${restoredBody.indexVersion ?? "?"}, ${restoredBody.chunks ?? "?"} chunks`,
  );
  const settled = await pool.query(
    "SELECT active_index_version AS v FROM index_state WHERE id = 1",
  );
  if (settled.rows[0].v === publishedVersion) {
    fail("pointer still points at the fixture index after reindex");
  }

  console.log("\nPROVEN");
  console.log("  sitemap discovery → robots → fetch → extract → embed → publish → serve → citation");
  console.log("  a 301 in the sitemap was followed and recorded, not silently dropped");
  console.log("  a page absent from the sitemap was not indexed");
  console.log("  the answer quoted the crawled number and cited the crawled URL");
  console.log("  the review gate was applied explicitly, not bypassed");
  console.log("  the demo index was restored afterwards");
  console.log("\nNot proven: AU's own site. Its edge returns 403 to automated clients.");
} catch (error) {
  if (!process.exitCode) process.exitCode = 1;
  if (!(error instanceof Error && /^FAIL/.test(error.message))) console.error(error);
} finally {
  api?.kill();
  if (publishedVersion !== null) {
    try {
      const current = await pool.query(
        "SELECT active_index_version AS v FROM index_state WHERE id = 1",
      );
      if (current.rows[0].v === publishedVersion) {
        console.log(`restoring curated index after an early exit (pointer still v${publishedVersion})`);
        await new Promise((resolve, reject) => {
          const child = spawn(
            process.execPath,
            [
              "--import",
              "tsx",
              "--input-type=module",
              "-e",
              "await (await import('./apps/api/src/services/corpus-index.ts')).reindexCorpus();",
            ],
            { env: process.env, stdio: ["ignore", "pipe", "pipe"] },
          );
          child.on("error", reject);
          child.on("exit", (code) =>
            code === 0 ? resolve() : reject(new Error(`restore exited ${code}`)),
          );
        });
      } else {
        console.log(`restore not needed: pointer is v${current.rows[0].v}`);
      }
    } catch (error) {
      console.error("restore failed:", error instanceof Error ? error.message : error);
    }
  }
  await pool.end();
  await site?.close();
}

function run(command, args, env, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks = { stdout: [], stderr: [] };
    child.stdout.on("data", (data) => chunks.stdout.push(data.toString()));
    child.stderr.on("data", (data) => chunks.stderr.push(data.toString()));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`worker exceeded ${timeoutMs} ms`));
    }, timeoutMs);
    child.on("error", reject);
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: chunks.stdout.join(""), stderr: chunks.stderr.join("") });
    });
  });
}
