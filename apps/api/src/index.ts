import { buildServer } from "./server";
import { env } from "./config";
import { startEmbeddedCrawlWorker, stopEmbeddedCrawlWorker } from "./crawl-worker";
import { closeDb } from "./db";
import { closeRedis } from "./redis";

const app = await buildServer({ logger: true });
startEmbeddedCrawlWorker();

let closing = false;

/**
 * Stop cleanly but not forever: an open SSE stream must not keep a replaced
 * container alive past the orchestrator's grace period.
 */
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, "shutting down");
  const watchdog = setTimeout(() => {
    app.log.error("shutdown exceeded 15s; exiting");
    process.exit(1);
  }, 15_000);
  watchdog.unref();
  try {
    stopEmbeddedCrawlWorker();
    await app.close();
    await closeDb();
    await closeRedis();
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, "shutdown failed");
    process.exit(1);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  app.log.error({ err: reason }, "unhandled rejection");
  void shutdown("unhandledRejection");
});
process.on("uncaughtException", (error) => {
  app.log.error({ err: error }, "uncaught exception");
  void shutdown("uncaughtException");
});

try {
  await app.listen({ port: env.PORT, host: env.HOST });
  app.log.info(
    `Sahaj API listening on http://${env.HOST}:${env.PORT} (chat=${env.CHAT_PROVIDER}, embeddings=${env.EMBEDDING_PROVIDER}, node=${env.NODE_ENV})`,
  );
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
