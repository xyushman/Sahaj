import type { FastifyInstance } from "fastify";
import { metricsSnapshot, prometheusMetrics } from "../services/metrics";

export async function metricsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/metrics", async (_req, reply) => {
    reply.header("content-type", "text/plain; version=0.0.4; charset=utf-8");
    reply.header("cache-control", "no-store");
    return prometheusMetrics();
  });

  app.get("/v1/admin/metrics", async () => metricsSnapshot());
}
