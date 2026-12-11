import type { FastifyInstance } from "fastify";
import { getPublishedConfig } from "../services/widget-config-store";

export async function widgetConfigRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/widget/config", async (_req, reply) => {
    reply.header("cache-control", "public, max-age=60");
    return getPublishedConfig();
  });
}
