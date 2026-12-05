import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import Redis from "ioredis";
import pg from "pg";

loadEnv({ path: resolve(process.cwd(), ".env") });
loadEnv({ path: resolve(process.cwd(), "../../.env") });

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sahaj:sahaj@localhost:5432/sahaj";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const HEARTBEAT_MS = Number(process.env.WORKER_HEARTBEAT_MS ?? 30_000);

const { Pool } = pg;
const pool = new Pool({ connectionString: DATABASE_URL, max: 2, connectionTimeoutMillis: 1_000 });
pool.on("error", () => undefined);

const redis = new Redis(REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  connectTimeout: 1_000,
  enableOfflineQueue: false,
});
redis.on("error", () => undefined);

/**
 * Phase 1 worker skeleton.
 *
 * Phase 2 fills in the crawler pipeline behind `runCrawlQueueOnce()`:
 *   discover sitemap -> allowlist filter -> fetch/parse -> hash/diff ->
 *   chunk -> embed -> write index_version -> swap pointer atomically.
 *
 * Keeping the process alive now proves the compose stack, heartbeat, and
 * shutdown path without pretending the crawler exists.
 */
async function heartbeat(): Promise<void> {
  const checks = await Promise.allSettled([
    pool.query("SELECT 1"),
    redis.status === "wait" ? redis.connect().then(() => redis.ping()) : redis.ping(),
  ]);

  const [db, cache] = checks;
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      worker: "sahaj-crawler",
      db: db.status === "fulfilled" ? "ok" : "down",
      redis: cache.status === "fulfilled" ? "ok" : "down",
      pendingRuns: await countPendingRuns(),
    }),
  );
}

async function countPendingRuns(): Promise<number | null> {
  try {
    const result = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM crawl_runs WHERE status = 'queued'",
    );
    return Number(result.rows[0]?.count ?? 0);
  } catch {
    return null;
  }
}

const timer = setInterval(() => {
  void heartbeat();
}, HEARTBEAT_MS);

async function shutdown(signal: string): Promise<void> {
  console.log(JSON.stringify({ at: new Date().toISOString(), worker: "shutdown", signal }));
  clearInterval(timer);
  redis.disconnect();
  await pool.end().catch(() => undefined);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.log(
  JSON.stringify({
    at: new Date().toISOString(),
    worker: "sahaj-crawler",
    state: "started",
    heartbeatMs: HEARTBEAT_MS,
  }),
);
void heartbeat();
