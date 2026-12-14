#!/usr/bin/env node
/**
 * Sahaj load probe.
 *
 * Opens real SSE turns against /v1/chat the way the widget does, one session
 * per virtual user, and reports latency percentiles and verdict mix. It is a
 * capacity measurement for a single API process, not a benchmark of a hosted
 * model: the provider in the target environment decides what "generation"
 * costs.
 *
 * Usage:
 *   node scripts/load.mjs --vus 500 --turns 2 --ramp 15000
 *   node scripts/load.mjs --vus 50 --turns 1 --base http://localhost:8081
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const args = parseArgs(process.argv.slice(2));
const TARGETS = String(args.base ?? process.env.SAHAJ_BASE ?? "http://localhost:8080")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const BASE = TARGETS[0];
const VUS = Number(args.vus ?? 50);
const TURNS = Number(args.turns ?? 1);
const RAMP_MS = Number(args.ramp ?? 5_000);
const TIMEOUT_MS = Number(args.timeout ?? 45_000);
const TURN_GAP_MS = Number(args.gap ?? 250);
const OUT = resolve(args.out ?? `benchmarks/load/run-${stamp()}.json`);

const QUESTIONS = [
  { lang: "en", message: "What is the minimum average monthly balance for a savings account?" },
  { lang: "en", message: "What documents do I need to open a savings account?" },
  { lang: "en", message: "What is the FD rate for senior citizens for 1 to 2 years?" },
  { lang: "hi", message: "बचत खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?" },
  { lang: "hinglish", message: "fd pe interest kitna milega senior citizen ko" },
  { lang: "en", message: "I lost my debit card. Block it for me." },
];

const results = [];
const errors = new Map();
const chatWindow = { start: Infinity, end: 0 };
const startedAt = new Date();
const startedMs = Date.now();

log(`load: ${VUS} VUs x ${TURNS} turns, ramp ${RAMP_MS} ms, targets ${TARGETS.join(" ")}`);

const progress = setInterval(() => {
  const done = results.length;
  const failed = results.filter((r) => r.error).length;
  log(`progress: ${done}/${VUS * TURNS} turns, ${failed} failed`);
}, 5_000);
progress.unref?.();

const workers = Array.from({ length: VUS }, (_, index) => runVU(index));

await Promise.all(workers);
clearInterval(progress);

const finishedAt = new Date();
const report = summarize(results, {
  base: BASE,
  targets: TARGETS,
  vus: VUS,
  turns: TURNS,
  rampMs: RAMP_MS,
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  durationMs: Date.now() - startedMs,
  // Session creation is one extra request per virtual user. Reporting the chat
  // window separately keeps "turns per second" about answer capacity rather
  // than about how fast 500 sessions can be minted.
  chatWindowMs: chatWindow.end > 0 ? chatWindow.end - chatWindow.start : 0,
  errors: Object.fromEntries(errors),
});

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`, "utf8");

printSummary(report, OUT);
if (report.totals.errors > 0) process.exitCode = 1;

/* ── virtual user ─────────────────────────────────────────────────────── */

async function runVU(index) {
  if (RAMP_MS > 0) {
    const delay = Math.round((index / Math.max(1, VUS)) * RAMP_MS);
    await sleep(delay);
  }

  const base = TARGETS[index % TARGETS.length];
  let session;
  try {
    session = await createSession(base);
  } catch (error) {
    for (let turn = 0; turn < TURNS; turn += 1) {
      results.push({ vu: index, turn, error: `session: ${message(error)}` });
      bump(`session: ${message(error)}`);
    }
    return;
  }

  for (let turn = 0; turn < TURNS; turn += 1) {
    const question = QUESTIONS[(index + turn) % QUESTIONS.length];
    try {
      results.push(await runTurn(index, turn, base, session, question));
    } catch (error) {
      results.push({ vu: index, turn, error: message(error) });
      bump(message(error));
    } finally {
      chatWindow.end = Math.max(chatWindow.end, Date.now());
    }
    if (TURN_GAP_MS > 0 && turn < TURNS - 1) await sleep(TURN_GAP_MS);
  }
}

async function createSession(base) {
  const res = await fetch(`${base}/v1/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-sahaj-key": "dev-site-key" },
    body: JSON.stringify({ lang: "en", pageUrl: "https://www.au.bank.in/" }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`session ${res.status}`);
  return res.json();
}

async function runTurn(vu, turn, base, session, question) {
  const started = performance.now();
  chatWindow.start = Math.min(chatWindow.start, Date.now());
  const res = await fetch(`${base}/v1/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
      "x-session-token": session.token,
    },
    body: JSON.stringify({ sessionId: session.sessionId, ...question }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    return { vu, turn, status: res.status, error: `http ${res.status} ${body.slice(0, 80)}` };
  }
  if (!res.body) return { vu, turn, status: res.status, error: "no stream" };

  let buffer = "";
  let firstEventMs = null;
  let done = null;
  let tokens = 0;

  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let cut = buffer.indexOf("\n\n");
    while (cut !== -1) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      cut = buffer.indexOf("\n\n");
      const event = block.match(/^event: (.+)$/m)?.[1];
      const data = block.match(/^data: (.+)$/m)?.[1];
      if (!event || !data) continue;
      if (firstEventMs === null) firstEventMs = performance.now() - started;
      if (event === "token") {
        tokens += 1;
        continue;
      }
      if (event === "done") {
        try {
          done = JSON.parse(data);
        } catch {
          /* the report treats a malformed done as a failed turn */
        }
      }
    }
  }

  const doneMs = performance.now() - started;
  if (!done) return { vu, turn, status: res.status, error: "missing done event", doneMs };

  return {
    vu,
    turn,
    status: res.status,
    lang: question.lang,
    firstEventMs: round(firstEventMs ?? doneMs),
    doneMs: round(doneMs),
    tokens: tokens || undefined,
    verdict: done.verdict,
    citations: Array.isArray(done.citations) ? done.citations.length : 0,
    latency: done.latencyMs,
  };
}

/* ── report ───────────────────────────────────────────────────────────── */

function summarize(rows, meta) {
  const ok = rows.filter((row) => !row.error);
  const failed = rows.filter((row) => row.error);
  const verdicts = {};
  for (const row of ok)
    verdicts[row.verdict ?? "unknown"] = (verdicts[row.verdict ?? "unknown"] ?? 0) + 1;

  const first = ok
    .map((row) => row.firstEventMs)
    .filter(isNumber)
    .sort(asc);
  const done = ok
    .map((row) => row.doneMs)
    .filter(isNumber)
    .sort(asc);
  const wall = Math.max(1, meta.durationMs) / 1000;
  const chatWall = meta.chatWindowMs > 0 ? meta.chatWindowMs / 1000 : null;

  return {
    ...meta,
    totals: {
      requests: rows.length,
      ok: ok.length,
      errors: failed.length,
      errorRate: round(rows.length === 0 ? 0 : failed.length / rows.length, 4),
      verdicts,
      citedTurns: ok.filter((row) => row.citations > 0).length,
      throughputRps: round(ok.length / wall, 2),
      chatTurnsPerSec: chatWall ? round(ok.length / chatWall, 2) : null,
    },
    latencyMs: {
      firstEvent: stats(first),
      done: stats(done),
    },
    failures: failed.slice(0, 25),
  };
}

function stats(values) {
  if (values.length === 0) return null;
  return {
    samples: values.length,
    min: values[0],
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    p99: percentile(values, 0.99),
    max: values[values.length - 1],
    mean: round(values.reduce((sum, value) => sum + value, 0) / values.length),
  };
}

function percentile(sorted, p) {
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

function printSummary(report, out) {
  const { totals, latencyMs } = report;
  log("");
  log(`requests     ${totals.requests}`);
  log(`ok / errors  ${totals.ok} / ${totals.errors} (${(totals.errorRate * 100).toFixed(2)}%)`);
  log(`throughput   ${totals.throughputRps} turns/s wall (includes session setup)`);
  log(`chat phase   ${totals.chatTurnsPerSec ?? "n/a"} turns/s (${report.chatWindowMs} ms window)`);
  log(`verdicts     ${JSON.stringify(totals.verdicts)}`);
  log(
    `first event  p50 ${ms(latencyMs.firstEvent?.p50)} · p95 ${ms(latencyMs.firstEvent?.p95)} · p99 ${ms(latencyMs.firstEvent?.p99)}`,
  );
  log(
    `done         p50 ${ms(latencyMs.done?.p50)} · p95 ${ms(latencyMs.done?.p95)} · p99 ${ms(latencyMs.done?.p99)}`,
  );
  log(`report       ${out}`);
}

/* ── helpers ──────────────────────────────────────────────────────────── */

function bump(kind) {
  errors.set(kind, (errors.get(kind) ?? 0) + 1);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const [key, inline] = token.slice(2).split("=");
    if (inline !== undefined) out[key] = inline;
    else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[key] = argv[(i += 1)];
    else out[key] = "true";
  }
  return out;
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function message(error) {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function asc(a, b) {
  return a - b;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function ms(value) {
  return value === undefined ? "n/a" : `${value} ms`;
}

function log(line) {
  console.log(line);
}
