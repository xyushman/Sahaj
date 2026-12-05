import { buildServer } from "./server";
import { env } from "./config";
import { closeDb } from "./db";
import { closeRedis } from "./redis";

const app = await buildServer({ logger: true });

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, "shutting down");
  await app.close();
  await closeDb();
  await closeRedis();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ port: env.PORT, host: env.HOST });
  app.log.info(
    `Sahaj API listening on http://${env.HOST}:${env.PORT} (chat=${env.CHAT_PROVIDER}, embeddings=${env.EMBEDDING_PROVIDER})`,
  );
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
