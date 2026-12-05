import type { FastifyInstance } from "fastify";
import { HealthResponseSchema } from "@sahaj/types";
import { getIndexVersion, pingDb } from "../db";
import { pingRedis } from "../redis";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/health", async () => {
    const [db, redis] = await Promise.all([pingDb(), pingRedis()]);
    const indexVersion = db === "ok" ? await getIndexVersion() : 1;

    return HealthResponseSchema.parse({
      status: db === "ok" && redis === "ok" ? "ok" : "degraded",
      indexVersion,
      deps: { db, redis, llm: "ok" },
    });
  });
}
