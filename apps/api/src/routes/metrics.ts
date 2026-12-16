import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { env } from "../config";
import { assertAdmin } from "../lib/admin-auth";
import { metricsSnapshot, prometheusMetrics } from "../services/metrics";

export async function metricsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/metrics", async (req, reply) => {
    reply.header("cache-control", "no-store");

    // Prometheus text is operational data. A deployment must choose between
    // publishing it with a bearer token or not publishing it at all.
    if (env.NODE_ENV === "production") {
      if (!env.METRICS_TOKEN) {
        reply.status(404);
        return { error: "not_found" };
      }
      const provided = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
      if (!safeEqual(provided, env.METRICS_TOKEN)) {
        reply.status(401);
        return { error: "unauthenticated" };
      }
    }

    reply.header("content-type", "text/plain; version=0.0.4; charset=utf-8");
    return prometheusMetrics();
  });

  app.get("/v1/admin/metrics", async (req) => {
    // A sibling plugin does not inherit the admin hook, so this route checks
    // for itself. Leaving it open leaked request counts and cost to anyone.
    assertAdmin(req);
    return metricsSnapshot();
  });
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
