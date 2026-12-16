import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { env } from "../config";
import { query } from "../db";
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
    return `${prometheusMetrics()}${await operationalMetrics()}`;
  });

  app.get("/v1/admin/metrics", async (req) => {
    // A sibling plugin does not inherit the admin hook, so this route checks
    // for itself. Leaving it open leaked request counts and cost to anyone.
    assertAdmin(req);
    return metricsSnapshot();
  });
}

async function operationalMetrics(): Promise<string> {
  try {
    const result = await query<{
      index_version: number | null;
      stale_findings: number;
      last_success: string | null;
      last_attempt: string | null;
      inflight: number;
    }>(`
      SELECT
        (SELECT active_index_version FROM index_state WHERE id = 1) AS index_version,
        (SELECT count(*)::int FROM stale_findings
          WHERE index_version = (SELECT active_index_version FROM index_state WHERE id = 1)) AS stale_findings,
        (SELECT extract(epoch FROM max(finished_at))::text FROM crawl_runs
          WHERE source = 'live' AND status = 'succeeded') AS last_success,
        (SELECT extract(epoch FROM max(created_at))::text FROM crawl_runs
          WHERE source = 'live') AS last_attempt,
        (SELECT count(*)::int FROM crawl_runs
          WHERE source = 'live' AND status IN ('queued', 'running')) AS inflight
    `);
    const row = result.rows[0];
    if (!row) return "";
    const lines = [
      "# HELP sahaj_index_version Active index version being served.",
      "# TYPE sahaj_index_version gauge",
      `sahaj_index_version ${row.index_version ?? 0}`,
      "# HELP sahaj_stale_findings Standing Content Health findings for the active index version.",
      "# TYPE sahaj_stale_findings gauge",
      `sahaj_stale_findings ${row.stale_findings}`,
      "# HELP sahaj_crawl_inflight Live crawls queued or running.",
      "# TYPE sahaj_crawl_inflight gauge",
      `sahaj_crawl_inflight ${row.inflight}`,
    ];
    if (row.last_success) {
      lines.push(
        "# HELP sahaj_crawl_last_success_timestamp_seconds Unix time of the last successful live crawl.",
        "# TYPE sahaj_crawl_last_success_timestamp_seconds gauge",
        `sahaj_crawl_last_success_timestamp_seconds ${row.last_success}`,
      );
    }
    if (row.last_attempt) {
      lines.push(
        "# HELP sahaj_crawl_last_attempt_timestamp_seconds Unix time of the last live crawl attempt.",
        "# TYPE sahaj_crawl_last_attempt_timestamp_seconds gauge",
        `sahaj_crawl_last_attempt_timestamp_seconds ${row.last_attempt}`,
      );
    }
    return `${lines.join("\n")}\n`;
  } catch {
    // Metrics must not fail when Postgres is down; /v1/health reports that.
    return "";
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
