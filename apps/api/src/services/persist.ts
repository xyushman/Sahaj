import type { AnswerPayload } from "./answer";
import { query } from "../db";

/**
 * Append-only conversation log. PII is scrubbed by the caller before this runs.
 * Failures are non-fatal: the answer has already been produced.
 */
export async function persistTurn(
  sessionId: string,
  userText: string,
  payload: AnswerPayload,
): Promise<void> {
  try {
    await query(
      `INSERT INTO messages (session_id, role, content_redacted, lang, intent)
       VALUES ($1, 'user', $2, $3, $4)`,
      [sessionId, userText, payload.meta.lang, payload.meta.intent],
    );

    await query(
      `INSERT INTO messages
         (session_id, role, content_redacted, lang, intent, answer_json, verdict, latency_ms,
          tokens_in, tokens_out, est_cost_usd, cache_hit)
       VALUES ($1, 'assistant', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        sessionId,
        payload.segments.map((segment) => segment.text).join("\n"),
        payload.meta.lang,
        payload.meta.intent,
        JSON.stringify(payload),
        payload.done.verdict,
        JSON.stringify(payload.done.stageMs ?? { totalMs: payload.done.latencyMs }),
        payload.done.usage?.inputTokens ?? 0,
        payload.done.usage?.outputTokens ?? 0,
        payload.done.usage?.costUsd ?? null,
        payload.done.usage?.tokensFrom === "cache",
      ],
    );

    await query("UPDATE sessions SET last_active_at = now() WHERE id = $1", [sessionId]);
  } catch {
    // No DB in a local demo is acceptable; never fail the user's answer for it.
  }
}
