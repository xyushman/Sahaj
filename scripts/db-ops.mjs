#!/usr/bin/env node
/**
 * Postgres backup, restore and restore-drill helper.
 *
 *   node scripts/db-ops.mjs backup  [--url postgres://...] [--out backups/file.dump]
 *   node scripts/db-ops.mjs restore --file backups/file.dump [--url ...] [--target-db name] [--force]
 *   node scripts/db-ops.mjs drill   [--url ...] [--report benchmarks/ops/restore-drill.json]
 *
 * Add `--compose` for the production-shaped stack in docker-compose.prod.yml;
 * it runs pg_dump/pg_restore inside the `postgres` service because that port is
 * intentionally not published on the host.
 *
 * Host mode uses the pgvector/pgvector:pg16 image for the PostgreSQL client
 * tools (pg_dump/pg_restore) and the `pg` package for SQL and scratch-database
 * verification, so no host PostgreSQL install is required.
 */
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL_IMAGE = "pgvector/pgvector:pg16";
const COMPOSE_ARGS = ["compose", "--env-file", ".env.production", "-f", "docker-compose.prod.yml"];
const DEFAULT_URL = "postgres://sahaj:sahaj@localhost:5432/sahaj";
const VERIFY_TABLES = [
  "schema_migrations",
  "index_state",
  "pages",
  "chunks",
  "facts",
  "config_versions",
  "crawl_runs",
  "stale_findings",
];

function parseArgs(argv) {
  const command = argv[0] ?? "drill";
  const flags = new Set();
  const values = new Map();
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const eq = token.indexOf("=");
    if (eq > 2) {
      values.set(token.slice(2, eq), token.slice(eq + 1));
    } else if (argv[index + 1] && !argv[index + 1].startsWith("--")) {
      values.set(token.slice(2), argv[index + 1]);
      index += 1;
    } else {
      flags.add(token.slice(2));
    }
  }
  return { command, flags, values };
}

function parseDatabaseUrl(value) {
  const url = new URL(value);
  if (!url.protocol.startsWith("postgres")) {
    throw new Error(`Unsupported database URL protocol: ${url.protocol}`);
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres";
  return {
    host: url.hostname,
    port: Number(url.port || 5432),
    user: decodeURIComponent(url.username || "postgres"),
    password: decodeURIComponent(url.password || ""),
    database,
    maintenanceDatabase: database === "postgres" ? "template1" : "postgres",
  };
}

function dockerHost(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "::1"
    ? "host.docker.internal"
    : host;
}

function runDockerTool(args, { input, capture = true, binaryStdout = false } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("docker", args, { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] });
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        const message = Buffer.concat(stderr).toString("utf8").trim();
        reject(new Error(`docker ${args[0]} failed (${code}): ${message || "no output"}`));
        return;
      }
      resolvePromise({
        stdout: binaryStdout ? Buffer.concat(stdout) : Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
    // Keep the unused capture flag meaningful for future transport changes.
    void capture;
  });
}

function runCompose(composeArgs, { input } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("docker", [...COMPOSE_ARGS, ...composeArgs], {
      cwd: ROOT,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        const message = Buffer.concat(stderr).toString("utf8").trim();
        reject(new Error(`docker compose ${composeArgs.join(" ")} failed (${code}): ${message}`));
        return;
      }
      resolvePromise({
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

async function connect(config, database = config.database) {
  const client = new pg.Client({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database,
  });
  await client.connect();
  return client;
}

async function tableCounts(client) {
  const counts = {};
  for (const table of VERIFY_TABLES) {
    const result = await client.query(`SELECT count(*)::int AS count FROM ${table}`);
    counts[table] = result.rows[0].count;
  }
  const index = await client.query(
    "SELECT active_index_version AS version FROM index_state WHERE id = 1",
  );
  const migrations = await client.query("SELECT max(name) AS latest FROM schema_migrations");
  const vector = await client.query(
    "SELECT extversion AS version FROM pg_extension WHERE extname = 'vector'",
  );
  return {
    tables: counts,
    activeIndexVersion: index.rows[0]?.version ?? null,
    latestMigration: migrations.rows[0]?.latest ?? null,
    pgvectorVersion: vector.rows[0]?.version ?? null,
  };
}

async function createScratch(config, name) {
  const admin = await connect(config, config.maintenanceDatabase);
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
}

async function dropScratch(config, name) {
  const admin = await connect(config, config.maintenanceDatabase);
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

async function hostDump(config, destination) {
  await mkdir(dirname(destination), { recursive: true });
  const dockerArgs = [
    "run",
    "--rm",
    "--add-host=host.docker.internal:host-gateway",
    "-e",
    `PGPASSWORD=${config.password}`,
    TOOL_IMAGE,
    "pg_dump",
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "-h",
    dockerHost(config.host),
    "-p",
    String(config.port),
    "-U",
    config.user,
    "-d",
    config.database,
  ];
  await new Promise((resolvePromise, reject) => {
    const stream = createWriteStream(destination);
    const child = spawn("docker", dockerArgs, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    const stderr = [];
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.stdout.pipe(stream);
    child.on("error", reject);
    stream.on("error", reject);
    child.on("close", (code) => {
      stream.end();
      if (code !== 0) {
        reject(
          new Error(
            `pg_dump failed (${code}): ${Buffer.concat(stderr).toString("utf8").trim() || "no output"}`,
          ),
        );
      } else {
        resolvePromise();
      }
    });
  });
}

async function hostRestore(config, database, dumpPath) {
  const directory = dirname(resolve(dumpPath));
  const file = basename(resolve(dumpPath));
  await runDockerTool(
    [
      "run",
      "--rm",
      "--add-host=host.docker.internal:host-gateway",
      "-e",
      `PGPASSWORD=${config.password}`,
      "-v",
      `${directory}:/backup:ro`,
      TOOL_IMAGE,
      "pg_restore",
      "--no-owner",
      "--no-privileges",
      "--exit-on-error",
      "-h",
      dockerHost(config.host),
      "-p",
      String(config.port),
      "-U",
      config.user,
      "-d",
      database,
      `/backup/${file}`,
    ],
    { binaryStdout: false },
  );
}

function composeEnv() {
  const file = join(ROOT, ".env.production");
  if (!existsSync(file)) throw new Error(".env.production missing; run pnpm prod:env first");
  const values = {};
  const text = readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (match) values[match[1]] = match[2].replace(/^"(.*)"$/, "$1");
  }
  return {
    user: values.POSTGRES_USER ?? "sahaj",
    database: values.POSTGRES_DB ?? "sahaj",
  };
}

async function composePsql(env, database, sql) {
  const result = await runCompose([
    "exec",
    "-T",
    "postgres",
    "psql",
    "-U",
    env.user,
    "-d",
    database,
    "-v",
    "ON_ERROR_STOP=1",
    "-tA",
    "-c",
    sql,
  ]);
  return result.stdout.trim();
}

async function composeCounts(env, database) {
  const tables = {};
  for (const table of VERIFY_TABLES) {
    tables[table] = Number(await composePsql(env, database, `SELECT count(*) FROM ${table}`));
  }
  const activeIndexVersion = Number(
    await composePsql(env, database, "SELECT active_index_version FROM index_state WHERE id = 1"),
  );
  const latestMigration =
    (await composePsql(env, database, "SELECT max(name) FROM schema_migrations")) || null;
  const pgvectorVersion =
    (await composePsql(
      env,
      database,
      "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
    )) || null;
  return { tables, activeIndexVersion, latestMigration, pgvectorVersion };
}

async function composeDump(env, destination) {
  await mkdir(dirname(destination), { recursive: true });
  const result = await new Promise((resolvePromise, reject) => {
    const stream = createWriteStream(destination);
    const child = spawn(
      "docker",
      [
        ...COMPOSE_ARGS,
        "exec",
        "-T",
        "postgres",
        "pg_dump",
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "-U",
        env.user,
        "-d",
        env.database,
      ],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] },
    );
    const stderr = [];
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.stdout.pipe(stream);
    child.on("error", reject);
    stream.on("error", reject);
    child.on("close", (code) => {
      stream.end();
      if (code !== 0) {
        reject(
          new Error(
            `compose pg_dump failed (${code}): ${Buffer.concat(stderr).toString("utf8").trim()}`,
          ),
        );
      } else {
        resolvePromise(true);
      }
    });
  });
  void result;
}

async function composeRestore(env, database, dumpPath) {
  const bytes = await readFile(dumpPath);
  await runCompose(
    [
      "exec",
      "-T",
      "postgres",
      "pg_restore",
      "--no-owner",
      "--no-privileges",
      "--exit-on-error",
      "-U",
      env.user,
      "-d",
      database,
    ],
    { input: bytes },
  );
}

function compareCounts(source, restored) {
  const differences = [];
  for (const table of VERIFY_TABLES) {
    if (source.tables[table] !== restored.tables[table]) {
      differences.push(
        `${table}: source ${source.tables[table]} vs restored ${restored.tables[table]}`,
      );
    }
  }
  if (source.activeIndexVersion !== restored.activeIndexVersion) {
    differences.push(
      `activeIndexVersion: source ${source.activeIndexVersion} vs restored ${restored.activeIndexVersion}`,
    );
  }
  if (source.latestMigration !== restored.latestMigration) {
    differences.push(
      `latestMigration: source ${source.latestMigration} vs restored ${restored.latestMigration}`,
    );
  }
  if (source.pgvectorVersion !== restored.pgvectorVersion) {
    differences.push(
      `pgvectorVersion: source ${source.pgvectorVersion} vs restored ${restored.pgvectorVersion}`,
    );
  }
  return differences;
}

function timestamp() {
  return new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");
}

async function backup({ flags, values }) {
  const compose = flags.has("compose");
  const destination = resolve(
    values.get("out") ?? join(ROOT, "backups", `sahaj-${timestamp()}.dump`),
  );
  const started = performance.now();
  if (compose) {
    const env = composeEnv();
    await composeDump(env, destination);
  } else {
    const config = parseDatabaseUrl(values.get("url") ?? process.env.DATABASE_URL ?? DEFAULT_URL);
    await hostDump(config, destination);
  }
  const bytes = (await stat(destination)).size;
  console.log(
    `Backup written to ${destination} (${bytes} bytes, ${Math.round(performance.now() - started)} ms).`,
  );
  return { destination, bytes };
}

async function restore({ flags, values }) {
  const file = values.get("file");
  if (!file) throw new Error("restore needs --file <dump>");
  const dumpPath = resolve(file);
  if (!existsSync(dumpPath)) throw new Error(`Dump not found: ${dumpPath}`);
  const compose = flags.has("compose");
  const target = values.get("target-db");
  if (!target || !/^[a-z_][a-z0-9_]*$/i.test(target)) {
    throw new Error("restore needs --target-db <name> (letters, digits and underscores only)");
  }
  if (!flags.has("force") && !/(restore|drill|scratch|test)/i.test(target)) {
    throw new Error(
      `Refusing to overwrite "${target}" without --force: restore targets must look like a scratch database (restore/drill/scratch/test).`,
    );
  }
  const started = performance.now();
  if (compose) {
    const env = composeEnv();
    await composePsql(env, "postgres", `DROP DATABASE IF EXISTS "${target}" WITH (FORCE)`);
    await composePsql(env, "postgres", `CREATE DATABASE "${target}"`);
    await composeRestore(env, target, dumpPath);
    console.log(
      `Restored ${resolve(file)} into compose database ${target} in ${Math.round(performance.now() - started)} ms.`,
    );
    return;
  }
  const config = parseDatabaseUrl(values.get("url") ?? process.env.DATABASE_URL ?? DEFAULT_URL);
  await createScratch(config, target);
  await hostRestore(config, target, dumpPath);
  console.log(
    `Restored ${resolve(file)} into ${target} (${config.host}:${config.port}) in ${Math.round(performance.now() - started)} ms.`,
  );
}

async function drill({ flags, values }) {
  const compose = flags.has("compose");
  const reportPath = resolve(
    values.get("report") ?? join(ROOT, "benchmarks", "ops", "restore-drill.json"),
  );
  const scratchName = values.get("scratch-db") ?? "sahaj_restore_drill";
  const dumpPath = resolve(
    values.get("file") ?? join(ROOT, "backups", `drill-${timestamp()}.dump`),
  );
  const keepDump = flags.has("keep") || values.has("file");
  const started = performance.now();

  let source;
  let restored;
  let dumpStarted;
  let dumpTookMs;
  let restoreTookMs;
  let dropTookMs = 0;
  const config = compose
    ? null
    : parseDatabaseUrl(values.get("url") ?? process.env.DATABASE_URL ?? DEFAULT_URL);
  const env = compose ? composeEnv() : null;

  try {
    if (compose) {
      source = await composeCounts(env, env.database);
      dumpStarted = performance.now();
      await composeDump(env, dumpPath);
      dumpTookMs = Math.round(performance.now() - dumpStarted);
      await composePsql(env, "postgres", `DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
      await composePsql(env, "postgres", `CREATE DATABASE "${scratchName}"`);
      const restoreStarted = performance.now();
      await composeRestore(env, scratchName, dumpPath);
      restoreTookMs = Math.round(performance.now() - restoreStarted);
      restored = await composeCounts(env, scratchName);
      const dropStarted = performance.now();
      await composePsql(env, "postgres", `DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
      dropTookMs = Math.round(performance.now() - dropStarted);
    } else {
      const sourceClient = await connect(config);
      try {
        source = await tableCounts(sourceClient);
      } finally {
        await sourceClient.end();
      }
      dumpStarted = performance.now();
      await hostDump(config, dumpPath);
      dumpTookMs = Math.round(performance.now() - dumpStarted);
      await createScratch(config, scratchName);
      try {
        const restoreStarted = performance.now();
        await hostRestore(config, scratchName, dumpPath);
        restoreTookMs = Math.round(performance.now() - restoreStarted);
        const restoredClient = await connect(config, scratchName);
        try {
          restored = await tableCounts(restoredClient);
        } finally {
          await restoredClient.end();
        }
      } finally {
        const dropStarted = performance.now();
        await dropScratch(config, scratchName);
        dropTookMs = Math.round(performance.now() - dropStarted);
      }
    }

    const differences = compareCounts(source, restored);
    const verified = differences.length === 0;
    const totalTookMs = Math.round(performance.now() - started);
    const bytes = (await stat(dumpPath)).size;
    const report = {
      drillAt: new Date().toISOString(),
      environment: compose ? "docker-compose.prod" : "local-postgres",
      source: compose
        ? { target: "sahaj-prod postgres service", database: env.database }
        : { target: dockerHost(config.host), port: config.port, database: config.database },
      scratchDatabase: scratchName,
      scratchDropped: true,
      verified,
      differences,
      timings: {
        dumpMs: dumpTookMs,
        restoreMs: restoreTookMs,
        dropScratchMs: dropTookMs,
        totalMs: totalTookMs,
      },
      dumpBytes: bytes,
      dumpRetained: keepDump,
      restored: {
        activeIndexVersion: restored.activeIndexVersion,
        latestMigration: restored.latestMigration,
        pgvectorVersion: restored.pgvectorVersion,
        tables: restored.tables,
      },
      sourceSummary: {
        activeIndexVersion: source.activeIndexVersion,
        latestMigration: source.latestMigration,
        pgvectorVersion: source.pgvectorVersion,
      },
    };
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(
      `Restore drill ${verified ? "PASSED" : "FAILED"}: dump ${bytes} bytes in ${dumpTookMs} ms, restore ${restoreTookMs} ms, total ${totalTookMs} ms. Report: ${reportPath}`,
    );
    if (!keepDump) await rm(dumpPath, { force: true });
    if (!verified) {
      console.error(`Differences detected:\n - ${differences.join("\n - ")}`);
      process.exitCode = 1;
    }
  } catch (error) {
    if (!keepDump) await rm(dumpPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  switch (args.command) {
    case "backup":
      await backup(args);
      break;
    case "restore":
      await restore(args);
      break;
    case "drill":
      await drill(args);
      break;
    default:
      throw new Error(`Unknown command "${args.command}". Use backup, restore or drill.`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
