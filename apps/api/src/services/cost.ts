import { query } from "../db";

export interface CostSummary {
  windowDays: number;
  /** Assistant turns recorded in the window, whatever the verdict. */
  turns: number;
  /** Turns that actually called the model (cache hits excluded). */
  modelTurns: number;
  cacheHits: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  avgCostUsd: number | null;
  /** Model turns whose model had no configured price. */
  unpricedTurns: number;
  searchOnly: number;
}

const WINDOW_DAYS = 30;

/**
 * Cost per interaction straight from the append-only message log. The numbers
 * come from what was persisted, not from in-process counters, so a restart
 * does not reset the dashboard.
 */
export async function costSummary(): Promise<CostSummary | null> {
  try {
    const result = await query<{
      turns: number;
      model_turns: number;
      cache_hits: number;
      tokens_in: number;
      tokens_out: number;
      cost_usd: number;
      unpriced_turns: number;
      search_only: number;
    }>(
      `SELECT count(*)::int AS turns,
              count(*) FILTER (WHERE NOT cache_hit AND (tokens_in > 0 OR tokens_out > 0))::int
                AS model_turns,
              count(*) FILTER (WHERE cache_hit)::int AS cache_hits,
              coalesce(sum(tokens_in), 0)::float8 AS tokens_in,
              coalesce(sum(tokens_out), 0)::float8 AS tokens_out,
              coalesce(sum(est_cost_usd), 0)::float8 AS cost_usd,
              count(*) FILTER (
                WHERE NOT cache_hit AND (tokens_in > 0 OR tokens_out > 0)
                  AND est_cost_usd IS NULL
              )::int AS unpriced_turns,
              count(*) FILTER (WHERE verdict = 'search_only')::int AS search_only
         FROM messages
        WHERE role = 'assistant'
          AND created_at > now() - ($1 || ' days')::interval`,
      [WINDOW_DAYS],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      windowDays: WINDOW_DAYS,
      turns: row.turns,
      modelTurns: row.model_turns,
      cacheHits: row.cache_hits,
      tokensIn: Math.round(row.tokens_in),
      tokensOut: Math.round(row.tokens_out),
      costUsd: row.cost_usd,
      avgCostUsd: row.model_turns > 0 ? row.cost_usd / row.model_turns : null,
      unpricedTurns: row.unpriced_turns,
      searchOnly: row.search_only,
    };
  } catch {
    return null;
  }
}
