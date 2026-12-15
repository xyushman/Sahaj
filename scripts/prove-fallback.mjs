#!/usr/bin/env node
/**
 * Provider failure proof. No network, no key.
 *
 *   fixture :8092  /v1/chat/completions   modes: ok | hang | 503
 *   API            CHAT_PROVIDER=openai   timeout 600 ms, one retry, breaker at 3 turns
 *
 * Proves the degradation ladder the deck describes:
 *   1. a hung model becomes `search_only` after N attempts, with ranked official
 *      pages, zero tokens and zero cost — not a fabricated answer;
 *   2. a 503 does the same and names `upstream`;
 *   3. the third failed turn opens the circuit, and the next request skips the
 *      model entirely (`attempts: 0`, fixture request count unchanged);
 *   4. after the cooldown one half-open probe is allowed; success closes it;
 *   5. Postgres recorded the degraded turns with cost 0 and the answered turn
 *      with the fixture's real usage.
 *
 *   node scripts/prove-fallback.mjs
 *
 * Requires Postgres from `docker compose up -d` and free ports 8092 (fixture
 * port is ephemeral).
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const API_PORT = 8092;
const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sahaj:sahaj@localhost:5432/sahaj";
const TOTAL = 6;
const TIMEOUT_MS = 600;
const COOLDOWN_MS = 3_000;
const USAGE = { prompt_tokens: 321, completion_tokens: 45 };
const EXPECTED_COST = (USAGE.prompt_tokens * 1 + USAGE.completion_tokens * 2) / 1_000_000;

function step(index, title, detail) {
  console.log(`  ${String(index).padStart(2)}/${TOTAL}  ${title.padEnd(24)} ${detail}`);
}

function fail(message) {
  console.error(`\nFAIL  ${message}`);
  process.exitCode = 1;
  throw new Error(message);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });
let fixture;
let api;
let session;

try {
  if (await portOpen(API_PORT)) fail(`port ${API_PORT} is already in use`);

  /* ── 1. fixture + API ──────────────────────────────────────────────────── */
  fixture = await startFixture();
  step(1, "fixture + API", `${fixture.origin}/v1, timeout ${TIMEOUT_MS} ms`);

  api = await startApi({
    CHAT_PROVIDER: "openai",
    OPENAI_API_KEY: "fixture-key",
    OPENAI_BASE_URL: `${fixture.origin}/v1`,
    OPENAI_CHAT_MODEL: "fixture-gpt",
    EMBEDDING_PROVIDER: "mock",
    LLM_TIMEOUT_MS: String(TIMEOUT_MS),
    LLM_RETRIES: "1",
    // Attempts, not user turns: each failed turn makes two attempts here.
    LLM_BREAKER_FAILURES: "6",
    LLM_BREAKER_COOLDOWN_MS: String(COOLDOWN_MS),
    CHAT_INPUT_USD_PER_MTOK: "1",
    CHAT_OUTPUT_USD_PER_MTOK: "2",
  });
  session = await createSession(api.base);

  const health = await getJson(`${api.base}/v1/health`);
  if (health.provider !== "openai") fail(`health reports provider=${health.provider}`);
  if (health.breaker?.status !== "closed") fail(`breaker starts ${health.breaker?.status}`);

  /* ── 2. a hung model becomes a page list, not an answer ────────────────── */
  fixture.mode = "hang";
  const beforeHang = fixture.requests;
  const hang = await chat("What is the minimum balance for a savings account?");
  const hangMs = hang.events.at(-1).at;

  if (hang.done.verdict !== "search_only") fail(`hung turn verdict ${hang.done.verdict}`);
  if (hang.done.fallback?.reason !== "timeout") {
    fail(`hung turn reason ${JSON.stringify(hang.done.fallback)}`);
  }
  if (hang.done.fallback?.attempts !== 2) {
    fail(`hung turn attempts ${hang.done.fallback?.attempts}, expected 1 + 1 retry`);
  }
  if (fixture.requests - beforeHang !== 2) {
    fail(`hung turn made ${fixture.requests - beforeHang} provider calls, expected 2`);
  }
  if (hangMs > TIMEOUT_MS * 2 + 1500) fail(`hung turn took ${hangMs} ms`);
  if (hang.done.usage?.costUsd !== 0 || hang.done.usage?.tokensFrom !== "none") {
    fail(`degraded turn billed: ${JSON.stringify(hang.done.usage)}`);
  }
  if (hang.citations.length < 1) fail("degraded turn cited no pages");
  const citedSegments = hang.segments.filter((segment) => segment.citations.length > 0);
  if (citedSegments.length !== hang.citations.length) {
    fail(
      `degraded turn had ${citedSegments.length} cited segments for ${hang.citations.length} pages`,
    );
  }
  if (!hang.events.some((event) => event.name === "retract")) {
    fail("degraded turn did not replace the (empty) stream explicitly");
  }
  step(
    2,
    "timeout → search_only",
    `${hang.done.fallback.attempts} attempts, ${hangMs} ms, ${hang.citations.length} ranked pages, $0`,
  );

  /* ── 3. a 503 degrades the same way, with a different reason ───────────── */
  fixture.mode = "503";
  const unavailable = await chat("What documents do I need for a savings account?");
  if (unavailable.done.verdict !== "search_only") {
    fail(`503 turn verdict ${unavailable.done.verdict}`);
  }
  if (unavailable.done.fallback?.reason !== "upstream") {
    fail(`503 turn reason ${JSON.stringify(unavailable.done.fallback)}`);
  }
  if (unavailable.done.usage?.costUsd !== 0) fail("503 turn reported a cost");
  step(3, "503 → search_only", "upstream, ranked pages, still $0");

  /* ── 4. third bad turn opens the circuit ───────────────────────────────── */
  const third = await chat("What is the annual locker fee?");
  if (third.done.verdict !== "search_only") fail(`third bad turn verdict ${third.done.verdict}`);
  const opened = await getJson(`${api.base}/v1/health`);
  if (opened.breaker?.status !== "open") {
    fail(`breaker is ${opened.breaker?.status} after three failed turns`);
  }
  if (opened.status !== "degraded") fail(`health still says ${opened.status}`);

  const beforeSkip = fixture.requests;
  const skipped = await chat("What is the UPI transaction limit?");
  if (skipped.done.verdict !== "search_only") fail(`skipped turn verdict ${skipped.done.verdict}`);
  if (skipped.done.fallback?.reason !== "circuit_open") {
    fail(`skipped turn reason ${JSON.stringify(skipped.done.fallback)}`);
  }
  if (skipped.done.fallback?.attempts !== 0) {
    fail(`skipped turn made ${skipped.done.fallback?.attempts} attempts`);
  }
  if (fixture.requests !== beforeSkip) {
    fail(`open circuit still called the provider ${fixture.requests - beforeSkip} time(s)`);
  }
  step(
    4,
    "circuit opens",
    `3 failed turns → open; next turn skipped the model, ${skipped.events.at(-1).at} ms`,
  );

  /* ── 5. one half-open probe, then recovery ─────────────────────────────── */
  await sleep(COOLDOWN_MS + 150);
  const half = await getJson(`${api.base}/v1/health`);
  if (half.breaker?.status !== "half_open")
    fail(`breaker after cooldown is ${half.breaker?.status}`);

  fixture.mode = "ok";
  const recovered = await chat("What is the minimum balance for a savings account?");
  if (recovered.done.verdict !== "answered") {
    fail(`recovered turn verdict ${recovered.done.verdict}`);
  }
  if (recovered.done.usage?.tokensFrom !== "provider") {
    fail(`recovered turn usage ${JSON.stringify(recovered.done.usage)}`);
  }
  if (Math.abs(recovered.done.usage.costUsd - EXPECTED_COST) > 1e-9) {
    fail(`recovered turn cost ${recovered.done.usage.costUsd}, expected ${EXPECTED_COST}`);
  }
  const closed = await getJson(`${api.base}/v1/health`);
  if (closed.breaker?.status !== "closed")
    fail(`breaker after success is ${closed.breaker?.status}`);
  step(
    5,
    "half-open → closed",
    `probe answered in ${recovered.events.at(-1).at} ms, cost $${recovered.done.usage.costUsd}`,
  );

  /* ── 6. persistence has the same numbers the stream showed ─────────────── */
  const rows = (
    await pool.query(
      `SELECT verdict, tokens_in, tokens_out, est_cost_usd::float8 AS cost, cache_hit
         FROM messages
        WHERE session_id = $1 AND role = 'assistant'
        ORDER BY created_at`,
      [session.sessionId],
    )
  ).rows;
  if (rows.length !== 5) fail(`persisted ${rows.length} assistant turns, expected 5`);
  const degraded = rows.filter((row) => row.verdict === "search_only");
  if (degraded.length !== 4) fail(`persisted ${degraded.length} search_only turns, expected 4`);
  for (const row of degraded) {
    if (row.cost !== 0) fail(`degraded turn persisted cost ${row.cost}`);
    if (row.tokens_in !== 0 || row.tokens_out !== 0) fail("degraded turn persisted tokens");
  }
  const answered = rows.find((row) => row.verdict === "answered");
  if (!answered) fail("no answered turn persisted");
  if (Math.abs(answered.cost - EXPECTED_COST) > 1e-9) {
    fail(`persisted cost ${answered.cost}, expected ${EXPECTED_COST}`);
  }
  if (
    answered.tokens_in !== USAGE.prompt_tokens ||
    answered.tokens_out !== USAGE.completion_tokens
  ) {
    fail(`persisted tokens ${answered.tokens_in}/${answered.tokens_out}`);
  }

  // The dashboard reads the same rows, not a parallel counter.
  const overview = await getJsonWithHeaders(`${api.base}/v1/admin/overview`, {
    "x-admin-token": "dev-admin-token",
  });
  if (!overview.cost) fail("admin overview has no cost summary");
  if (overview.cost.costUsd < EXPECTED_COST - 1e-9) {
    fail(`cost summary says $${overview.cost.costUsd}, expected at least $${EXPECTED_COST}`);
  }
  if (!(overview.cost.avgCostUsd > 0)) fail("cost summary has no average");
  if (overview.metrics.searchOnly < 4) {
    fail(`metrics counted ${overview.metrics.searchOnly} search-only turns, expected at least 4`);
  }
  step(
    6,
    "persisted",
    `${rows.length} turns · 4 search_only at $0 · 1 answered at $${answered.cost} · dashboard agrees`,
  );

  console.log("\nProvider failures degrade to ranked pages, never to invented prose.");
} catch (error) {
  if (process.exitCode !== 1) fail(error instanceof Error ? error.message : String(error));
} finally {
  if (api) await api.stop().catch(() => undefined);
  if (fixture) await fixture.close().catch(() => undefined);
  await pool.end().catch(() => undefined);
}

/* ── chat client ────────────────────────────────────────────────────────── */

async function chat(message) {
  const requestAt = Date.now();
  const response = await fetch(`${api.base}/v1/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
    },
    body: JSON.stringify({
      sessionId: session.sessionId,
      message,
      lang: "en",
    }),
  });
  if (!response.ok) fail(`/v1/chat returned HTTP ${response.status}`);

  const events = [];
  await readSse(response, (event) => events.push({ ...event, at: Date.now() - requestAt }));
  const done = events.find((event) => event.name === "done");
  if (!done) fail("stream ended without a done event");
  const segments = events.filter((event) => event.name === "segment").map((event) => event.data);
  const citations = events.find((event) => event.name === "citations")?.data ?? [];

  // A search-only payload arrives whole, so the server retracts the empty draft.
  const retract = events.find((event) => event.name === "retract");
  const finalSegments = retract ? retract.data.segments : segments;
  return {
    events,
    segments: finalSegments,
    citations,
    done: retract ? retract.data.done : done.data,
  };
}

/* ── fixture ────────────────────────────────────────────────────────────── */

async function startFixture() {
  const state = { mode: "ok", requests: 0, origin: "", close: null };

  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.writeHead(404).end("not found");
      return;
    }
    state.requests += 1;
    const body = await readJson(req);

    if (state.mode === "hang") {
      // Hold the socket until the client aborts. The safety timer only matters
      // for the server's own shutdown.
      const timer = setTimeout(() => res.destroy(), 15_000);
      await once(req, "close");
      clearTimeout(timer);
      return;
    }

    if (state.mode === "503") {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "fixture upstream unavailable" } }));
      return;
    }

    const grounded = answerFromPrompt(body);
    if (!body.stream) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(grounded.segment) } }],
          usage: USAGE,
        }),
      );
      return;
    }

    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.flushHeaders();
    const delta = (value) => `data: ${JSON.stringify({ choices: [{ delta: value }] })}\r\n\r\n`;
    const line = JSON.stringify(grounded.segment);
    for (const piece of [line.slice(0, 40), line.slice(40, 120), `${line.slice(120)}\n`]) {
      res.write(delta({ content: piece }));
      await sleep(20);
    }
    res.write(delta({ content: `${JSON.stringify({ followUps: [], confidence: 0.86 })}\n` }));
    res.write(
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\r\n\r\n`,
    );
    res.write(`data: ${JSON.stringify({ choices: [], usage: USAGE })}\r\n\r\n`);
    res.write("data: [DONE]\r\n\r\n");
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  state.origin = `http://127.0.0.1:${address.port}`;
  state.close = () => new Promise((resolve) => server.close(resolve));
  return state;
}

function answerFromPrompt(body) {
  const system = body.messages?.find((message) => message.role === "system")?.content ?? "";
  const user = body.messages?.find((message) => message.role === "user")?.content ?? "";
  if (!system.includes("SOURCE CHUNKS")) throw new Error("system prompt was not the grounded one");

  const blocks = [];
  const pattern =
    /<chunk id="([^"]+)" title="([^"]*)" url="([^"]*)" rank="\d+">\n([\s\S]*?)\n<\/chunk>/g;
  for (const match of user.matchAll(pattern)) {
    blocks.push({ id: match[1], text: match[4] });
  }
  const block = blocks.find((entry) => entry.text.trim().length >= 60) ?? blocks[0];
  if (!block) throw new Error("prompt had no chunk blocks");

  return {
    segment: { text: quoteFrom(block.text), citations: [block.id] },
  };
}

/** Quote at most two sentences, verbatim, so the verifier can support them. */
function quoteFrom(text) {
  const sentences = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?।])\s+/)
    .filter(Boolean);
  let quote = "";
  for (const sentence of sentences) {
    if (quote && quote.length + sentence.length > 320) break;
    quote = quote ? `${quote} ${sentence}` : sentence;
    if (quote.length >= 120) break;
  }
  return quote;
}

/* ── API process ────────────────────────────────────────────────────────── */

async function startApi(extraEnv) {
  const child = spawn(process.execPath, ["--import", "tsx", "apps/api/src/index.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(API_PORT),
      HOST: "127.0.0.1",
      DATABASE_URL,
      RATE_LIMIT_ENABLED: "false",
      ANSWER_CACHE_ENABLED: "false",
      LOG_LEVEL: "warn",
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const errors = [];
  child.stderr.on("data", (data) => errors.push(data.toString()));

  const base = `http://127.0.0.1:${API_PORT}`;
  let healthy = false;
  for (let attempt = 0; attempt < 80 && !healthy; attempt += 1) {
    await sleep(250);
    if (child.exitCode !== null) break;
    try {
      healthy = (await fetch(`${base}/v1/health`)).ok;
    } catch {
      /* not listening yet */
    }
  }
  if (!healthy) {
    await stopChild(child);
    console.error(errors.join("").slice(-2000));
    fail("API did not become healthy");
  }

  return {
    base,
    stop: async () => {
      await stopChild(child);
      for (let attempt = 0; attempt < 40; attempt += 1) {
        if (!(await portOpen(API_PORT))) return;
        await sleep(100);
      }
      fail(`API kept :${API_PORT} open after shutdown`);
    },
  };
}

async function stopChild(child) {
  if (child.exitCode !== null) return;
  child.kill();
  await Promise.race([once(child, "exit"), sleep(5_000)]);
}

async function createSession(base) {
  const response = await fetch(`${base}/v1/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-sahaj-key": "dev-site-key" },
    body: JSON.stringify({ lang: "en", pageUrl: "https://www.au.bank.in/" }),
  });
  if (!response.ok) fail(`/v1/sessions returned HTTP ${response.status}`);
  return response.json();
}

/* ── plumbing ───────────────────────────────────────────────────────────── */

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) fail(`${url} returned HTTP ${response.status}`);
  return response.json();
}

async function getJsonWithHeaders(url, headers) {
  const response = await fetch(url, { headers });
  if (!response.ok) fail(`${url} returned HTTP ${response.status}`);
  return response.json();
}

async function readSse(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const name = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (name) onEvent({ name, data: data ? JSON.parse(data) : null });
      boundary = buffer.indexOf("\n\n");
    }
  }
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    const done = (open) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(open);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(500, () => done(false));
  });
}
