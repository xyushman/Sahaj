import type { Pool } from "pg";

/**
 * The 24-hour refresh guarantee.
 *
 * The worker wakes on a timer, and once the last successful live refresh is
 * older than CRAWL_REFRESH_HOURS (default 24) it queues one scheduled run.
 * A queued or running crawl suppresses a second one, and a transaction-scoped
 * advisory lock makes the check safe with more than one worker replica.
 */
export const DEFAULT_REFRESH_HOURS = 24;
export const DEFAULT_STALE_AFTER_DAYS = 180;

export interface ScheduleConfig {
  enabled: boolean;
  intervalMs: number;
  staleAfterMs: number;
}

function integer(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Expected an integer between ${min} and ${max}, got ${value}`);
  }
  return parsed;
}

export function scheduleConfig(env: NodeJS.ProcessEnv = process.env): ScheduleConfig {
  const off = env.CRAWL_SCHEDULE === "off" || env.CRAWL_SCHEDULE === "false";
  return {
    enabled: !off,
    intervalMs:
      integer(env.CRAWL_REFRESH_HOURS, DEFAULT_REFRESH_HOURS, 1, 24 * 30) * 60 * 60 * 1000,
    staleAfterMs:
      integer(env.CRAWL_STALE_AFTER_DAYS, DEFAULT_STALE_AFTER_DAYS, 1, 3650) * 24 * 60 * 60 * 1000,
  };
}

/**
 * Queue a scheduled crawl when one is due. Returns the new run id, or null
 * when no run was needed (fresh, already queued, still running, or disabled).
 */
export async function scheduleCrawlIfDue(
  pool: Pool,
  options: { now?: Date; intervalMs?: number; enabled?: boolean } = {},
): Promise<string | null> {
  const now = options.now ?? new Date();
  const intervalMs = options.intervalMs ?? scheduleConfig().intervalMs;
  const enabled = options.enabled ?? scheduleConfig().enabled;
  if (!enabled) return null;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Two replicas polling at once: the second waits, then sees the first's row.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('sahaj.crawl.schedule')::bigint)");
    const success = await client.query<{ at: Date | null }>(
      "SELECT max(finished_at) AS at FROM crawl_runs WHERE source = 'live' AND status = 'succeeded'",
    );
    const active = await client.query<{ id: string }>(
      "SELECT id FROM crawl_runs WHERE source = 'live' AND status IN ('queued', 'running') LIMIT 1",
    );
    const scheduled = await client.query<{ at: Date | null }>(
      "SELECT max(created_at) AS at FROM crawl_runs WHERE source = 'live' AND trigger_type = 'schedule'",
    );
    if (active.rows[0]) {
      await client.query("COMMIT");
      return null;
    }
    const lastSuccess = success.rows[0]?.at ?? null;
    const lastScheduled = scheduled.rows[0]?.at ?? null;
    const fresh = (value: Date | null) =>
      value !== null && now.getTime() - value.getTime() < intervalMs;
    // A failed scheduled run waits for the next window; fire only when neither
    // a success nor a scheduled attempt falls inside the current interval.
    if (fresh(lastSuccess) || fresh(lastScheduled)) {
      await client.query("COMMIT");
      return null;
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO crawl_runs (index_version, trigger_type, triggered_by, mode, created_at)
       VALUES (0, 'schedule', 'scheduler', 'incremental', $1) RETURNING id`,
      [now],
    );
    const id = inserted.rows[0]!.id;
    await client.query(
      `INSERT INTO audit_log (actor, action, entity, entity_id, after)
       VALUES ('scheduler', 'crawl.schedule', 'crawl_runs', $1, $2)`,
      [id, JSON.stringify({ intervalMs, now: now.toISOString(), lastSuccessAt: lastSuccess })],
    );
    await client.query("COMMIT");
    return id;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
