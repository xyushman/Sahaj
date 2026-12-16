#!/usr/bin/env node
/**
 * One command for the whole demo stack.
 *
 *   pnpm demo
 *
 * Brings up Postgres and Redis, applies migrations, seeds idempotently, starts
 * the API, the public site, the operations console and the widget playground,
 * waits until each one answers, indexes the corpus if the database has no
 * index, then prints the URLs and the demo keys.
 *
 * Safe to re-run. If the four surfaces are already up, it prints the banner and
 * exits 0. If a port is held by something else, it says which one and stops
 * rather than killing a process it did not start.
 *
 *   pnpm demo --no-docker   # services already running elsewhere
 *   pnpm demo --reset       # DESTRUCTIVE: docker compose down -v first
 *   pnpm demo --once        # boot, verify, tear down, exit 0 — a smoke test
 *
 * Ctrl+C stops the surfaces it started. Docker is left running, because the
 * next start should take two seconds, not two minutes.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

const args = new Set(process.argv.slice(2));
const noDocker = args.has("--no-docker");
const reset = args.has("--reset");
const once = args.has("--once");

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sahaj:sahaj@localhost:5432/sahaj";
const API = "http://localhost:8080";
const SURFACES = [
  ["API", 8080, `${API}/v1/health`],
  ["Public site", 5173, "http://localhost:5173/"],
  ["Operations console", 5174, "http://localhost:5174/"],
  ["Widget playground", 5175, "http://localhost:5175/"],
];

const startedAt = Date.now();
let child = null;
let started = false;
let stopping = false;

const say = (message) =>
  console.log(`${((Date.now() - startedAt) / 1000).toFixed(1).padStart(5)}s  ${message}`);

class Stop extends Error {}

function fail(message, hint) {
  console.error(`\n  ${message}`);
  if (hint) console.error(`  ${hint}`);
  console.error("");
  throw new Stop(message);
}

async function main() {
  try {
    await boot();
  } catch (error) {
    if (started && !stopping) {
      say("startup failed: stopping the surfaces this run started");
      await teardown();
    }
    throw error;
  }
}

async function boot() {
  if (!existsSync("pnpm-lock.yaml")) {
    fail(
      "Run this from the repository root.",
      "scripts/demo.mjs expects pnpm-lock.yaml beside it.",
    );
  }

  // Windows cannot read through the junctions pnpm creates here, so Node resolves
  // workspace packages from the mirrored copies under node_modules. A stale
  // mirror hides new exports and surfaces as a module error, not a stale file.
  if (process.platform === "win32" && existsSync("scripts/sync-workspace.mjs")) {
    const sync = spawnSync(process.execPath, ["scripts/sync-workspace.mjs"], {
      encoding: "utf8",
    });
    if (sync.status !== 0) {
      fail(
        "Could not refresh the workspace package mirrors.",
        sync.stderr.trim() || "Run `node scripts/sync-workspace.mjs` and try again.",
      );
    }
  }

  /* 1. Docker services */
  if (!noDocker) {
    say("checking Docker");
    const info = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
      encoding: "utf8",
    });
    if (info.status !== 0) {
      fail(
        "Docker is not running.",
        "Start Docker Desktop, or run `pnpm demo --no-docker` against services you already have.",
      );
    }
    say(`Docker ${info.stdout.trim()}`);

    if (reset) {
      say("--reset: removing containers and volumes");
      docker(["compose", "down", "-v"]);
    }

    say("bringing up postgres and redis");
    docker(["compose", "up", "-d", "postgres", "redis"]);
  }

  /* 2. Postgres and Redis reachable */
  say("waiting for Postgres");
  await waitFor(postgresReady, 90_000, "Postgres did not accept a connection");
  say("Postgres ready");

  say("waiting for Redis");
  await waitFor(() => portOpen(6379), 60_000, "Redis did not open :6379");
  say("Redis ready");

  /* 3. Migrations and seed, both idempotent */
  say("applying migrations");
  run(process.execPath, ["scripts/migrate.mjs"], "migrations failed");

  say("seeding demo rows");
  run(process.execPath, ["scripts/seed.mjs"], "seed failed");

  /* 4. Ports: reuse or refuse */
  const busy = [];
  for (const [name, port] of SURFACES) {
    if (await portOpen(port)) busy.push({ name, port });
  }

  if (busy.length === SURFACES.length) {
    if (!(await allHealthy())) {
      fail(
        `All four ports are in use, but not every surface answers: ${busy
          .map((entry) => entry.port)
          .join(", ")}`,
        "Stop the processes on those ports and re-run.",
      );
    }
    const { health, indexLine } = await snapshot();
    banner("already running", health, indexLine);
    return;
  }

  if (busy.length > 0) {
    fail(
      `Port${busy.length > 1 ? "s" : ""} already in use: ${busy
        .map((entry) => `${entry.port} (${entry.name})`)
        .join(", ")}`,
      "This script will not kill a process it did not start. Stop that one and re-run.",
    );
  }

  /* 5. Start the four surfaces */
  say("starting API, site, console and widget");
  startSurfaces();
  started = true;

  say("waiting for the surfaces to answer (first run compiles each one)");
  await Promise.all(
    SURFACES.map(([name, port]) =>
      waitFor(
        () => portOpen(port),
        180_000,
        `${name} never opened :${port}`,
        `${name} still starting`,
      ),
    ),
  );
  await waitFor(allHealthy, 180_000, "All ports opened, but not every surface answers");
  say("all four surfaces answer");

  /* 6. Index if the database has none, then report */
  const { health, indexLine } = await snapshot();
  banner("ready", health, indexLine);
  if (once) {
    say("--once: stopping the surfaces");
    await teardown();
    process.exit(0);
  }
  await new Promise(() => {});
}

/* ── the running surfaces ───────────────────────────────────────────────── */

function startSurfaces() {
  const command = [
    "pnpm",
    "exec",
    "turbo",
    "run",
    "dev",
    "--filter=@sahaj/api",
    "--filter=@sahaj/web",
    "--filter=@sahaj/admin",
    "--filter=@sahaj/widget",
  ].join(" ");
  child = spawn(command, {
    stdio: "inherit",
    env: process.env,
    shell: true,
    detached: process.platform !== "win32",
  });
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`\n  A dev surface exited (code ${code}). Fix it and re-run.`);
    process.exit(code ?? 1);
  });
  watchSignals();
}

/**
 * Stop what this run started. Docker stays up: the next start should take two
 * seconds, not two minutes. Ctrl+C during startup lands here too, so a failed
 * boot never leaves four orphaned dev servers holding the ports.
 */
async function teardown() {
  stopping = true;
  if (child) killTree(child);
  const closed = await Promise.all(SURFACES.map(([, port]) => waitClosed(port, 8_000)));
  const stuck = SURFACES.filter((_, index) => !closed[index]).map(([, port]) => port);
  if (stuck.length > 0) {
    console.error(`  Ports still held after teardown: ${stuck.join(", ")}`);
  }
}

function watchSignals() {
  const shutdown = (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`\n  ${signal}: stopping the surfaces; Docker is left running`);
    if (child) killTree(child);
    process.exit(130);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

/* ── state and reporting ────────────────────────────────────────────────── */

async function snapshot() {
  const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
  let indexLine = "index unknown";
  try {
    const state = await pool.query(
      `SELECT s.active_index_version AS version,
              (SELECT count(*) FROM chunks c WHERE c.index_version = s.active_index_version) AS chunks
         FROM index_state s WHERE s.id = 1`,
    );
    const version = state.rows[0]?.version ?? 1;
    const chunks = Number(state.rows[0]?.chunks ?? 0);
    if (chunks > 0) {
      indexLine = `index v${version}, ${chunks} chunks`;
    } else {
      say(`database has no chunks for index v${version}; indexing the corpus`);
      const response = await fetch(`${API}/v1/admin/reindex`, {
        method: "POST",
        headers: { "x-admin-token": process.env.ADMIN_TOKEN ?? "dev-admin-token" },
      });
      if (!response.ok) {
        fail(
          `Reindex returned HTTP ${response.status}`,
          "The API is up but the corpus could not be indexed. Check the API log above.",
        );
      }
      const report = await response.json();
      indexLine = `index v${report.indexVersion}, ${report.chunks} chunks, ${report.pages} pages`;
    }
  } finally {
    await pool.end();
  }
  const health = await (await fetch(`${API}/v1/health`)).json();
  return { health, indexLine };
}

function banner(state, health, indexLine) {
  console.log(
    [
      "",
      `  ${state === "ready" ? "Sahaj is up." : "Sahaj is already up."}`,
      "",
      "  Public site          http://localhost:5173",
      "  Workspace            http://localhost:5173/app",
      "  Operations console   http://localhost:5174",
      "  Widget playground    http://localhost:5175",
      `  API                  ${API}/v1/health`,
      "",
      `  Provider             ${health.provider}`,
      `  Index                ${indexLine}`,
      `  Corpus               ${health.corpus.pages} pages, ${health.corpus.chunks} chunks, ${health.corpus.facts} facts`,
      `  Deps                 db ${health.deps.db}, redis ${health.deps.redis}, model ${health.deps.llm}`,
      "",
      "  Site key             dev-site-key",
      "  Admin token          dev-admin-token",
      "",
      "  Ask: What documents do I need to open a savings account?",
      "       What is the annual locker fee at the Patna branch?   (cannot_find)",
      "       I lost my debit card. Block it for me.               (handoff)",
      "",
      state === "ready" ? "  Ctrl+C stops these surfaces. Docker stays up." : "",
      "",
    ]
      .filter((line) => line !== "")
      .join("\n") + "\n",
  );
}

/* ── plumbing ───────────────────────────────────────────────────────────── */

function docker(argv) {
  const result = spawnSync("docker", argv, { stdio: "inherit" });
  if (result.status !== 0) fail(`docker ${argv.join(" ")} failed`, "Read Docker's output above.");
}

function run(command, argv, error) {
  const result = spawnSync(command, argv, { stdio: "inherit", timeout: 120_000 });
  if (result.status !== 0) fail(error, `Command: ${command} ${argv.join(" ")}`);
}

async function postgresReady() {
  const client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 1_500 });
  try {
    await client.connect();
    await client.query("select 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** True if anything accepts TCP on the port. Vite binds ::1, Fastify 127.0.0.1. */
async function portOpen(port) {
  return (await tcpOpen("127.0.0.1", port)) || (await tcpOpen("::1", port));
}

function tcpOpen(host, port) {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (open) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(open);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(1_000, () => done(false));
  });
}

async function waitClosed(port, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (!(await portOpen(port))) return true;
    await sleep(250);
  }
  return false;
}

async function allHealthy() {
  for (const [, , url] of SURFACES) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3_000) });
      if (!response.ok) return false;
    } catch {
      return false;
    }
  }
  return true;
}

async function waitFor(check, timeoutMs, message, progress) {
  const began = Date.now();
  const until = began + timeoutMs;
  let noted = began;
  while (Date.now() < until) {
    if (await check()) return;
    if (progress && Date.now() - noted > 15_000) {
      say(`${progress} (${Math.round((Date.now() - began) / 1000)}s)`);
      noted = Date.now();
    }
    await sleep(700);
  }
  fail(message, "The dev output above says why. Fix that and re-run.");
}

function killTree(target) {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(target.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-target.pid, "SIGTERM");
    } catch {
      target.kill("SIGTERM");
    }
  }
}

main().catch((error) => {
  if (!(error instanceof Stop)) console.error(error);
  process.exitCode = 1;
});
