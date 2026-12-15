#!/usr/bin/env node
/**
 * Provider adapter proof, with no key and no network.
 *
 *   fixture :8091  /v1/chat/completions  OpenAI-shaped SSE, adversarial framing
 *                  /v1/embeddings        1024-d deterministic vectors
 *   API            CHAT_PROVIDER=openai        → /v1/chat streams verified segments
 *                  EMBEDDING_PROVIDER=openai   → reindex writes 1024-d vectors
 *
 * The adapters, retrieval, verifier and SSE server are the production code. The
 * fixture deliberately breaks frames the way real transports do: CRLF line
 * endings, keep-alive comments, a `data:` line split across TCP writes, an empty
 * delta, a malformed payload and a final `[DONE]`.
 *
 *   node scripts/prove-provider.mjs
 *
 * Requires Postgres from `docker compose up -d` and a free port 8091.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { connect } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sahaj:sahaj@localhost:5432/sahaj";
const API_PORT = 8091;
const GAP_MS = 600;
const QUESTION = "What documents do I need to open a savings account?";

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
let fixture;
let api;
let fixtureVersion = null;

try {
  /* ── 1. local provider ─────────────────────────────────────────────────── */
  fixture = await startFakeOpenAi();
  step(1, 9, "fixture provider", `${fixture.origin}/v1, OpenAI wire format`);

  /* ── 2. API on the adapter ─────────────────────────────────────────────── */
  api = await startApi({
    CHAT_PROVIDER: "openai",
    OPENAI_API_KEY: "fixture-key",
    OPENAI_BASE_URL: `${fixture.origin}/v1`,
    OPENAI_CHAT_MODEL: "fixture-gpt",
    EMBEDDING_PROVIDER: "mock",
    // Deliberately simple prices so the cost arithmetic is checkable by hand.
    CHAT_INPUT_USD_PER_MTOK: "1",
    CHAT_OUTPUT_USD_PER_MTOK: "2",
  });
  const health = await getJson(`${api.base}/v1/health`);
  if (health.provider !== "openai") fail(`health reports provider=${health.provider}`);
  if (health.deps.llm !== "ok") fail(`health reports llm=${health.deps.llm}`);
  step(
    2,
    9,
    "API is running the adapter",
    `provider ${health.provider}, index v${health.indexVersion}`,
  );

  /* ── 3. streaming answer ───────────────────────────────────────────────── */
  const session = await createSession(api.base);
  const events = [];
  const requestAt = Date.now();
  const response = await fetch(`${api.base}/v1/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
      "x-session-token": session.token,
    },
    body: JSON.stringify({ sessionId: session.sessionId, message: QUESTION, lang: "en" }),
  });
  if (!response.ok) fail(`/v1/chat returned HTTP ${response.status}`);
  await readSse(response, (event) => events.push({ ...event, at: Date.now() - requestAt }));

  const tokens = events.filter((event) => event.name === "token");
  const segments = events.filter((event) => event.name === "segment");
  const done = events.find((event) => event.name === "done");
  const error = events.find((event) => event.name === "error");
  const retract = events.find((event) => event.name === "retract");

  if (error) fail(`stream reported ${error.data.code}: ${error.data.error}`);
  if (!done) fail("stream ended without a done event");
  if (segments.length !== 1) fail(`expected one streamed segment, got ${segments.length}`);
  if (!fixture.quote) fail("the fixture never produced a grounded quote");

  const firstToken = tokens[0];
  const firstSegment = segments[0];
  if (!firstToken || !firstSegment) fail("no token or segment reached the client");
  if (done.at - firstSegment.at < GAP_MS - 200) {
    fail(
      `segment arrived ${done.at - firstSegment.at} ms before done; ` +
        `the fixture held the rest for ${GAP_MS} ms, so this was not incremental`,
    );
  }
  step(
    3,
    9,
    "answer streamed while the model was still writing",
    `first token ${firstToken.at} ms, first verified segment ${firstSegment.at} ms, done ${done.at} ms`,
  );

  /* ── 4. what the adapter actually sent ─────────────────────────────────── */
  const chat = fixture.chatRequests[0];
  if (fixture.chatRequests.length !== 1) {
    fail(`expected one chat request, got ${fixture.chatRequests.length}`);
  }
  if (chat.authorization !== "Bearer fixture-key") {
    fail(`authorization header was ${JSON.stringify(chat.authorization)}`);
  }
  if (chat.body.model !== "fixture-gpt") fail(`model was ${chat.body.model}`);
  if (chat.body.stream !== true) fail("stream flag was not set");
  if (chat.body.stream_options?.include_usage !== true) {
    fail("streaming request did not ask for usage on the final chunk");
  }
  if (chat.body.response_format !== undefined) {
    fail("streaming request asked for JSON mode, which blocks NDJSON");
  }
  const system = chat.body.messages?.[0]?.content ?? "";
  const user = chat.body.messages?.[1]?.content ?? "";
  if (!system.includes("retrieval-grounded"))
    fail("system prompt did not carry the grounded contract");
  if (!user.includes(QUESTION)) fail("user prompt did not carry the question");
  if (!user.includes('<chunk id="')) fail("user prompt carried no retrieved chunks");
  step(
    4,
    9,
    "request shape",
    "POST /v1/chat/completions, Bearer key, stream, no JSON mode, chunks in prompt",
  );

  /* ── 5. what came back ─────────────────────────────────────────────────── */
  const streamedText = tokens.map((event) => event.data.text).join("");
  const segment = segments[0].data;
  const expected = fixture.quote.segment;
  if (segment.text !== expected.text) {
    fail(
      `segment text differs from the fixture quote:\n  got ${segment.text}\n  want ${expected.text}`,
    );
  }
  if (streamedText !== segment.text) {
    fail("the tokens on screen do not reassemble to the verified segment");
  }
  if (retract) fail("the server retracted text it had already streamed");
  if (done.data.verdict !== "answered") fail(`verdict ${done.data.verdict}`);
  if (!(done.data.stageMs.firstToken < done.data.latencyMs)) {
    fail("firstToken is not earlier than total latency");
  }
  const verification = done.data.verification;
  if (verification.citationAccuracy !== 1)
    fail(`citationAccuracy ${verification.citationAccuracy}`);
  if (verification.numericFidelity !== 1) fail(`numericFidelity ${verification.numericFidelity}`);
  if (verification.segmentsDropped !== 0) fail(`segmentsDropped ${verification.segmentsDropped}`);

  // Usage is read from the wire, priced from configuration, and stated with its basis.
  const usage = done.data.usage;
  if (!usage) fail("done event carried no usage");
  if (usage.tokensFrom !== "provider") fail(`tokensFrom ${usage.tokensFrom}`);
  if (usage.priceSource !== "env") fail(`priceSource ${usage.priceSource}`);
  if (usage.inputTokens !== 321 || usage.outputTokens !== 45) {
    fail(`usage was ${usage.inputTokens}/${usage.outputTokens}, fixture sent 321/45`);
  }
  const expectedCost = (321 * 1 + 45 * 2) / 1_000_000;
  if (Math.abs(usage.costUsd - expectedCost) > 1e-9) {
    fail(`costUsd ${usage.costUsd}, expected ${expectedCost}`);
  }

  const citations = events.find((event) => event.name === "citations")?.data ?? [];
  if (!citations.some((citation) => citation.url === fixture.quote.url)) {
    fail(
      `answer did not cite ${fixture.quote.url}: ` +
        JSON.stringify(citations.map((citation) => citation.url)),
    );
  }
  step(
    5,
    9,
    "verified answer",
    `quotes chunk ${expected.citations[0].slice(0, 8)}, cites ${fixture.quote.url.replace("https://", "")}`,
  );

  /* ── 6. non-streaming call ─────────────────────────────────────────────── */
  const plain = await (
    await fetch(`${api.base}/v1/chat?stream=false`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-session-token": session.token,
      },
      body: JSON.stringify({ sessionId: session.sessionId, message: QUESTION, lang: "en" }),
    })
  ).json();
  if (plain.done?.verdict !== "answered") fail(`non-stream verdict ${plain.done?.verdict}`);
  if (plain.done?.usage?.tokensFrom !== "provider") {
    fail(`non-stream usage was ${JSON.stringify(plain.done?.usage)}`);
  }
  const plainRequest = fixture.chatRequests[1];
  if (!plainRequest) fail("the fixture saw no non-streaming request");
  if (plainRequest.body.stream !== false) fail("non-streaming request set stream=true");
  if (plainRequest.body.response_format?.type !== "json_object") {
    fail("non-streaming request did not ask for JSON mode");
  }
  step(6, 9, "non-streaming call", "JSON mode requested, whole document parsed");

  /* ── 7. embedding adapter behind a reindex ─────────────────────────────── */
  await api.stop();
  api = await startApi({
    CHAT_PROVIDER: "openai",
    OPENAI_API_KEY: "fixture-key",
    OPENAI_BASE_URL: `${fixture.origin}/v1`,
    OPENAI_CHAT_MODEL: "fixture-gpt",
    EMBEDDING_PROVIDER: "openai",
    OPENAI_EMBEDDING_MODEL: "fixture-embed",
    EMBEDDING_DIMENSIONS: "1024",
  });

  const reindexed = await fetch(`${api.base}/v1/admin/reindex`, {
    method: "POST",
    headers: { "x-admin-token": "dev-admin-token" },
  });
  if (!reindexed.ok) fail(`reindex returned HTTP ${reindexed.status}`);
  const build = await reindexed.json();
  if (build.mode !== "postgres") fail(`reindex mode ${build.mode}`);
  if (!Number.isInteger(build.indexVersion)) fail("reindex returned no index version");
  fixtureVersion = build.indexVersion;

  const embedRequest = fixture.embeddingRequests.at(-1);
  if (!embedRequest) fail("the fixture saw no embeddings request");
  if (embedRequest.authorization !== "Bearer fixture-key") {
    fail(`embeddings authorization was ${JSON.stringify(embedRequest.authorization)}`);
  }
  if (embedRequest.body.model !== "fixture-embed")
    fail(`embedding model ${embedRequest.body.model}`);
  if (embedRequest.body.dimensions !== 1024) fail(`dimensions ${embedRequest.body.dimensions}`);
  if (embedRequest.body.input?.length !== build.chunks) {
    fail(`embedded ${embedRequest.body.input?.length} texts for ${build.chunks} chunks`);
  }

  const vectors = (
    await pool.query(
      `SELECT count(*)::int AS n,
              count(*) FILTER (WHERE embedding_model = 'openai')::int AS tagged,
              min(vector_dims(embedding)) AS min_dims,
              max(vector_dims(embedding)) AS max_dims,
              count(DISTINCT md5(embedding::text))::int AS distinct_vectors
         FROM chunks WHERE index_version = $1`,
      [fixtureVersion],
    )
  ).rows[0];
  if (vectors.n === 0) fail("reindex wrote no chunks");
  if (vectors.tagged !== vectors.n) fail(`${vectors.tagged}/${vectors.n} rows tagged openai`);
  if (vectors.min_dims !== 1024 || vectors.max_dims !== 1024) {
    fail(`vector dimensions ${vectors.min_dims}..${vectors.max_dims}`);
  }
  if (vectors.distinct_vectors < 2) fail("every chunk received the same vector");
  step(
    7,
    9,
    "embedding adapter indexed the corpus",
    `v${build.indexVersion}, ${vectors.n} chunks, ${vectors.min_dims}-d, ${vectors.distinct_vectors} distinct vectors`,
  );

  /* ── 8. retrieval through the adapter ──────────────────────────────────── */
  const beforeQuery = fixture.embeddingRequests.length;
  const secondSession = await createSession(api.base);
  const secondEvents = [];
  const second = await fetch(`${api.base}/v1/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
      "x-session-token": secondSession.token,
    },
    body: JSON.stringify({ sessionId: secondSession.sessionId, message: QUESTION, lang: "en" }),
  });
  if (!second.ok) fail(`second /v1/chat returned HTTP ${second.status}`);
  await readSse(second, (event) => secondEvents.push(event));
  const secondDone = secondEvents.find((event) => event.name === "done");
  if (secondDone?.data?.verdict !== "answered") {
    fail(`answer on provider embeddings was ${secondDone?.data?.verdict}`);
  }
  const queryEmbedding = fixture.embeddingRequests
    .slice(beforeQuery)
    .find((request) => request.body.input?.some((text) => /documents/i.test(text)));
  if (!queryEmbedding) fail("the query was never embedded through the adapter");
  step(
    8,
    9,
    "retrieval used the adapter embeddings",
    `query embedded, verdict ${secondDone.data.verdict}`,
  );

  /* ── 9. restore the curated index ──────────────────────────────────────── */
  await api.stop();
  api = null;
  const restored = await restoreCurated();
  fixtureVersion = null;
  step(9, 9, "curated index restored", `active v${restored.version}, ${restored.chunks} chunks`);

  console.log("\nPROVEN");
  console.log("  OpenAI-compatible chat adapter: request shape and bearer auth");
  console.log("  SSE parsing survived CRLF, comments, splits, empty deltas and junk");
  console.log("  the first verified segment reached the client before generation finished");
  console.log("  streamed tokens reassembled to the verified segment, with no retraction");
  console.log("  the non-streaming path asked for JSON mode and parsed the document");
  console.log("  the embedding adapter wrote 1024-d vectors and retrieval used it at query time");
  console.log("  the demo index was restored afterwards");
  console.log("\nNot proven: a hosted endpoint. No key was used and the base URL is 127.0.0.1.");
  console.log("Gemini speaks a different wire format and is not covered by this fixture.");
} catch (error) {
  if (!process.exitCode) process.exitCode = 1;
  if (!(error instanceof Error && /^FAIL/.test(error.message))) console.error(error);
} finally {
  await api?.stop();
  await fixture?.close();
  if (fixtureVersion !== null) {
    try {
      const current = await pool.query(
        "SELECT active_index_version AS v FROM index_state WHERE id = 1",
      );
      if (current.rows[0].v === fixtureVersion) {
        console.log(
          `restoring curated index after an early exit (pointer still v${fixtureVersion})`,
        );
        await restoreCurated();
      }
    } catch (error) {
      console.error("restore failed:", error instanceof Error ? error.message : error);
      console.error("run `pnpm db:migrate && pnpm db:seed` or POST /v1/admin/reindex to recover");
    }
  }
  await pool.end();
}

/* ── fixture provider ───────────────────────────────────────────────────── */

async function startFakeOpenAi() {
  const state = {
    origin: "",
    chatRequests: [],
    embeddingRequests: [],
    quote: null,
    errors: [],
    close: null,
  };

  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "POST") {
        res.writeHead(405).end("POST only");
        return;
      }
      const body = await readJson(req);
      if (req.url === "/v1/chat/completions") {
        state.chatRequests.push({ authorization: req.headers.authorization, body });
        if (body.stream) {
          await streamChat(res, body, state);
        } else {
          const grounded = answerFromPrompt(body);
          const content = `${JSON.stringify(grounded.segment)}\n${JSON.stringify(grounded.meta)}\n`;
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              choices: [{ message: { content } }],
              usage: { prompt_tokens: 210, completion_tokens: 33 },
            }),
          );
        }
        return;
      }
      if (req.url === "/v1/embeddings") {
        state.embeddingRequests.push({ authorization: req.headers.authorization, body });
        const dimensions = Number(body.dimensions ?? 1024);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            model: body.model,
            data: body.input.map((text, index) => ({
              index,
              embedding: fakeVector(text, dimensions),
            })),
          }),
        );
        return;
      }
      res.writeHead(404).end("not found");
    } catch (error) {
      state.errors.push(error instanceof Error ? error : new Error(String(error)));
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
      res.end(error instanceof Error ? error.message : "fixture error");
    }
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  state.origin = `http://127.0.0.1:${server.address().port}`;
  state.close = () =>
    new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(resolve);
    });
  return state;
}

async function streamChat(res, body, state) {
  const grounded = answerFromPrompt(body);
  state.quote = grounded;

  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  res.flushHeaders();
  res.write(": keep-alive\r\n\r\n");

  const delta = (value) => `data: ${JSON.stringify({ choices: [{ delta: value }] })}\r\n\r\n`;

  // Frames a real transport produces: a role-only delta, an empty delta and a
  // payload that is not JSON. None of them may throw or leak into the answer.
  res.write(delta({ role: "assistant", content: "" }));
  res.write(delta({ content: "" }));
  res.write("data: {not-json}\r\n\r\n");

  const line = JSON.stringify(grounded.segment);
  const pieces = [line.slice(0, 24), line.slice(24, 72), `${line.slice(72)}\n`];
  res.write(delta({ content: pieces[0] }));
  res.write(delta({ content: pieces[1] }));
  await sleep(120);
  // The third piece's SSE frame is split across two TCP writes, mid-JSON.
  const frame = delta({ content: pieces[2] });
  const cut = Math.floor(frame.length * 0.55);
  res.write(frame.slice(0, cut));
  await sleep(40);
  res.write(frame.slice(cut));

  // Hold the rest so the first segment is measurably earlier than done.
  await sleep(GAP_MS);
  res.write(delta({ content: `${JSON.stringify(grounded.meta)}\n` }));
  res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\r\n\r\n`);
  // Usage arrives on a final chunk with an empty choices array, exactly as the
  // OpenAI API sends it when stream_options.include_usage is set.
  res.write(
    `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 321, completion_tokens: 45 } })}\r\n\r\n`,
  );
  res.write("data: [DONE]\r\n\r\n");
  res.end();
}

function answerFromPrompt(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const user = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
  const blocks = [];
  const pattern =
    /<chunk id="([^"]+)" title="([^"]*)" url="([^"]*)" rank="\d+">\n([\s\S]*?)\n<\/chunk>/g;
  for (const match of user.matchAll(pattern)) {
    blocks.push({
      id: match[1],
      title: decodeAttribute(match[2]),
      url: decodeAttribute(match[3]),
      text: match[4],
    });
  }

  const block = blocks.find((entry) => entry.text.trim().length >= 60) ?? blocks[0];
  if (!block) throw new Error("prompt had no <chunk> blocks to ground the answer");

  return {
    segment: { text: quoteFrom(block.text), citations: [block.id] },
    meta: { followUps: ["How do I open a savings account?"], confidence: 0.86 },
    chunkId: block.id,
    title: block.title,
    url: block.url,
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

function decodeAttribute(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function fakeVector(text, dimensions) {
  const digest = createHash("sha256").update(text).digest();
  const vector = new Array(dimensions);
  for (let index = 0; index < dimensions; index += 1) {
    vector[index] = (digest[index % digest.length] / 255) * 2 - 1;
  }
  return vector;
}

/* ── API process ────────────────────────────────────────────────────────── */

async function startApi(extraEnv) {
  const child = spawn(process.execPath, ["--import", "tsx", "apps/api/src/index.ts"], {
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
    child,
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

async function restoreCurated() {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      "await (await import('./apps/api/src/services/corpus-index.ts')).reindexCorpus();",
    ],
    {
      env: {
        ...process.env,
        DATABASE_URL,
        CHAT_PROVIDER: "mock",
        EMBEDDING_PROVIDER: "mock",
        LOG_LEVEL: "warn",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const errors = [];
  child.stderr.on("data", (data) => errors.push(data.toString()));
  await once(child, "exit");
  if (child.exitCode !== 0) {
    console.error(errors.join("").slice(-2000));
    fail(`curated reindex exited ${child.exitCode}`);
  }
  const row = (
    await pool.query(
      `SELECT s.active_index_version AS version,
              (SELECT count(*)::int FROM chunks c WHERE c.index_version = s.active_index_version) AS chunks
         FROM index_state s WHERE s.id = 1`,
    )
  ).rows[0];
  if (row.chunks === 0) fail("curated index restored with zero chunks");
  return row;
}

/* ── plumbing ───────────────────────────────────────────────────────────── */

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) fail(`${url} returned HTTP ${response.status}`);
  return response.json();
}

/** Read SSE incrementally, in arrival order, so timings are real. */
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
