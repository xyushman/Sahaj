import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { isOfficialHost } from "../config";
import { getPool, query } from "../db";
import { AppError } from "../lib/errors";
import { parseOrThrow } from "../lib/validate";

const CrawlRequest = z
  .object({
    mode: z.enum(["incremental", "full"]).default("incremental"),
    urls: z
      .array(
        z
          .string()
          .url()
          .max(2048)
          .refine((value) => {
            const url = new URL(value);
            return (
              url.protocol === "https:" &&
              isOfficialHost(url.hostname) &&
              !url.port &&
              !url.username &&
              !url.password
            );
          }, "Only public HTTPS pages on an official host are allowed"),
      )
      .min(1)
      .max(100)
      .optional(),
  })
  .strict();
const RunId = z.string().uuid();
const Limit = z.coerce.number().int().min(1).max(200);

async function queue(
  mode: "incremental" | "full",
  urls?: string[],
  retryOf?: string,
): Promise<string> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string }>(
      `INSERT INTO crawl_runs (index_version, trigger_type, triggered_by, mode, requested_urls)
       VALUES (0, $1, 'admin', $2, $3) RETURNING id`,
      [retryOf ? "retry" : "manual", mode, urls ?? null],
    );
    const id = result.rows[0]!.id;
    await client.query(
      `INSERT INTO audit_log (actor, action, entity, entity_id, after)
       VALUES ('admin', 'crawl.queue', 'crawl_runs', $1, $2)`,
      [id, JSON.stringify({ mode, urls: urls ?? null, retryOf: retryOf ?? null })],
    );
    await client.query("COMMIT");
    return id;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const runColumns = `r.id, r.index_version AS "indexVersion", r.trigger_type AS "triggerType",
  r.mode, r.status, r.source,
  r.source_label AS "sourceLabel", r.source_captured_at AS "sourceCapturedAt",
  r.pages_seen AS "pagesSeen", r.pages_indexed AS "pagesIndexed", r.pages_duplicate AS "pagesDuplicate",
  r.pages_changed AS "pagesChanged", r.pages_unchanged AS "pagesUnchanged", r.pages_failed AS "pagesFailed",
  r.chunks_written AS "chunksWritten", r.started_at AS "startedAt", r.finished_at AS "finishedAt",
  r.created_at AS "createdAt", r.error_summary AS "errorSummary"`;

export function registerCrawlRoutes(app: FastifyInstance): void {
  app.post("/v1/admin/crawl/runs", async (req, reply) => {
    const { mode, urls } = parseOrThrow(CrawlRequest, req.body ?? {});
    return reply.code(202).send({ runId: await queue(mode, urls) });
  });

  app.get<{ Querystring: { limit?: string } }>("/v1/admin/crawl/runs", async (req) => {
    const limit = parseOrThrow(Limit.default(20), req.query.limit);
    const refreshHours = Math.min(
      24 * 30,
      Math.max(1, Math.trunc(Number(process.env.CRAWL_REFRESH_HOURS ?? 24)) || 24),
    );
    const [runs, active, state, stale] = await Promise.all([
      query(`SELECT ${runColumns} FROM crawl_runs r ORDER BY r.created_at DESC, r.id LIMIT $1`, [
        limit,
      ]),
      query(`SELECT s.active_index_version AS "indexVersion", r.id AS "runId",
        r.pages_indexed AS "pagesIndexed", r.chunks_written AS "chunksWritten", r.source, r.source_label AS "sourceLabel"
        FROM index_state s LEFT JOIN crawl_runs r ON r.index_version = s.active_index_version
        AND r.status = 'succeeded' WHERE s.id = 1`),
      query<{
        lastSuccessAt: Date | null;
        lastScheduledAt: Date | null;
        queuedRunId: string | null;
      }>(
        `SELECT
           (SELECT max(finished_at) FROM crawl_runs WHERE source = 'live' AND status = 'succeeded') AS "lastSuccessAt",
           (SELECT max(created_at) FROM crawl_runs WHERE source = 'live' AND trigger_type = 'schedule') AS "lastScheduledAt",
           (SELECT id FROM crawl_runs WHERE source = 'live' AND status IN ('queued', 'running') LIMIT 1) AS "queuedRunId"`,
      ),
      query<{
        id: string;
        pageId: string;
        url: string;
        title: string;
        reason: string;
        detectedAt: Date;
      }>(
        `SELECT sf.id, sf.page_id AS "pageId", p.canonical_url AS url, p.title, sf.reason,
                sf.detected_at AS "detectedAt"
         FROM stale_findings sf JOIN pages p ON p.id = sf.page_id
         WHERE sf.index_version = (SELECT active_index_version FROM index_state WHERE id = 1)
           AND sf.status = 'open'
         ORDER BY sf.detected_at DESC, p.canonical_url LIMIT 100`,
      ),
    ]);
    const row = state.rows[0] ?? { lastSuccessAt: null, lastScheduledAt: null, queuedRunId: null };
    const lastSuccess = row.lastSuccessAt ? new Date(row.lastSuccessAt) : null;
    const lastAttempt = row.lastScheduledAt ? new Date(row.lastScheduledAt) : null;
    const anchor = [lastSuccess, lastAttempt]
      .filter((value): value is Date => value !== null)
      .reduce<Date | null>((latest, value) => (!latest || value > latest ? value : latest), null);
    const nextDueAt = anchor ? new Date(anchor.getTime() + refreshHours * 3_600_000) : null;
    const enabled = !["off", "false"].includes(
      String(process.env.CRAWL_SCHEDULE ?? "on").toLowerCase(),
    );
    return {
      runs: runs.rows,
      active: active.rows[0] ?? null,
      schedule: {
        enabled,
        refreshHours,
        lastSuccessAt: lastSuccess,
        lastScheduledAt: lastAttempt,
        nextDueAt,
        queuedRunId: row.queuedRunId,
      },
      stale: stale.rows,
    };
  });

  app.get<{ Params: { id: string } }>("/v1/admin/crawl/runs/:id", async (req) => {
    const id = parseOrThrow(RunId, req.params.id);
    const [run, findings, counts] = await Promise.all([
      query(`SELECT ${runColumns} FROM crawl_runs r WHERE r.id = $1`, [id]),
      query(
        "SELECT url, kind, detail FROM crawl_findings WHERE run_id = $1 ORDER BY kind, url LIMIT 200",
        [id],
      ),
      query(
        "SELECT kind, count(*)::int AS count FROM crawl_findings WHERE run_id = $1 GROUP BY kind",
        [id],
      ),
    ]);
    if (!run.rows[0]) throw new AppError(404, "NOT_FOUND", "Crawl run was not found");
    return { ...run.rows[0], findings: findings.rows, findingCounts: counts.rows };
  });

  app.get<{ Params: { id: string }; Querystring: { status?: string; limit?: string } }>(
    "/v1/admin/crawl/runs/:id/jobs",
    async (req) => {
      const id = parseOrThrow(RunId, req.params.id);
      const filters = z.object({
        status: z.enum(["queued", "fetching", "done", "failed", "skipped"]).optional(),
        limit: Limit.default(50),
      });
      const { status, limit } = parseOrThrow(filters, req.query);
      const jobs = await query(
        `SELECT url, status, attempts, http_status AS "httpStatus", last_error AS "lastError",
         redirect_chain AS "redirectChain", final_url AS "finalUrl" FROM crawl_jobs
         WHERE run_id = $1 AND ($2::crawl_job_status IS NULL OR status = $2)
         ORDER BY enqueued_at, id LIMIT $3`,
        [id, status ?? null, limit],
      );
      return { jobs: jobs.rows };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/v1/admin/crawl/runs/:id/retry-failed",
    async (req, reply) => {
      const id = parseOrThrow(RunId, req.params.id);
      const result = await query<{ mode: "incremental" | "full"; requested_urls: string[] | null }>(
        "SELECT mode, requested_urls FROM crawl_runs WHERE id = $1 AND source = 'live' AND status IN ('failed','partial')",
        [id],
      );
      const previous = result.rows[0];
      if (!previous)
        throw new AppError(
          409,
          "CONFLICT",
          "Only failed or partial live crawls can be retried here. Rerun the import command for an archive.",
        );
      return reply
        .code(202)
        .send({ runId: await queue(previous.mode, previous.requested_urls ?? undefined, id) });
    },
  );
}
