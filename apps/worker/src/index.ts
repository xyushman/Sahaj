import { ai, embeddingModelId } from "@sahaj/api/ai";
import pg from "pg";
import { parseArgs } from "node:util";
import { importContentArchive, openContentArchive } from "./archive";
import { runCrawlQueueOnce, type CrawlConfig } from "./crawl";
import { AU_HOSTS, AU_SITEMAP, normalizeUrl } from "./discovery";
import { planCrawl } from "./plan";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://sahaj:sahaj@localhost:5432/sahaj",
  max: 2,
  connectionTimeoutMillis: 2_000,
});
pool.on("error", (error) => console.warn("[crawler] Postgres connection:", error.message));

const sitemaps = (process.env.CRAWL_SITEMAPS ?? AU_SITEMAP).split(",").map((value) => value.trim());
/**
 * AU's public site by default. A local fixture sets CRAWL_HOSTS and
 * CRAWL_ALLOW_INSECURE=1 so the full crawl → publish → serve path can be
 * exercised end to end without pretending to be a browser against AU.
 */
const hosts = (process.env.CRAWL_HOSTS ?? AU_HOSTS.join(","))
  .split(",")
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);
const allowInsecure = process.env.CRAWL_ALLOW_INSECURE === "1";
if (sitemaps.some((url) => !normalizeUrl(url, hosts, undefined, allowInsecure)))
  throw new Error(
    allowInsecure
      ? "CRAWL_SITEMAPS must contain http(s) URLs on CRAWL_HOSTS"
      : "CRAWL_SITEMAPS must contain HTTPS AU Bank URLs",
  );
if (ai.embeddings.dimensions !== 1024)
  throw new Error("The crawl index requires 1024-dimensional embeddings");

function numberSetting(key: string, fallback: number, min: number): number {
  const value = Number(process.env[key] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min)
    throw new Error(`${key} must be an integer >= ${min}`);
  return value;
}

const config: CrawlConfig = {
  hosts,
  sitemaps,
  maxPages: numberSetting("CRAWL_MAX_PAGES", 5_000, 1),
  requestIntervalMs: numberSetting("CRAWL_REQUEST_INTERVAL_MS", 500, 500),
  embeddingModel: embeddingModelId,
  embed: (texts) => ai.embeddings.embed(texts),
  allowInsecure,
};

let stopping = false;
let timer: NodeJS.Timeout | undefined;
let wake: (() => void) | undefined;
function stop() {
  stopping = true;
  clearTimeout(timer);
  wake?.();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

const pollMs = numberSetting("CRAWL_POLL_MS", 5_000, 100);
const { values } = parseArgs({
  options: { once: { type: "boolean" }, archive: { type: "string" }, plan: { type: "boolean" } },
});
const once = values.once;
try {
  if (values.plan) {
    const plan = await planCrawl(sitemaps, { maxPages: config.maxPages });
    console.log(JSON.stringify(plan, null, 2));
    if (!plan.ready) process.exitCode = 2;
  } else if (values.archive) {
    const archive = await openContentArchive(values.archive, config.maxPages);
    const result = await importContentArchive(pool, config, archive);
    console.log(JSON.stringify(result));
    if (result.status !== "succeeded") process.exitCode = 1;
  } else {
    console.log("[crawler] worker started");
    do {
      try {
        await runCrawlQueueOnce(pool, config);
      } catch (error) {
        console.error("[crawler] queue error:", error);
        if (once) process.exitCode = 1;
      }
      if (!once && !stopping) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          timer = setTimeout(resolve, pollMs);
        });
      }
    } while (!once && !stopping);
  }
} finally {
  await pool.end();
}
