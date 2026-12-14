import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { getPool, query } from "../db";
import { AppError } from "../lib/errors";
import { parseOrThrow } from "../lib/validate";
import { UNRESOLVED_FACT } from "../services/fact-policy";

const Id = z.string().uuid();
const Note = z.string().trim().min(1).max(500);
const factStatus = z.enum(["ok", "needs_review", "rejected"]);
const conflictStatus = z.enum(["open", "acknowledged", "resolved", "false_positive"]);
const pageSize = z.coerce.number().int().min(1).max(200).default(50);
const activeVersion = "(SELECT active_index_version FROM index_state WHERE id = 1)";
const reviewFields = `f.id, f.product, f.attribute, f.value_text AS "value", f.unit, f.qualifier,
  f.effective_from::text AS "effectiveFrom", f.effective_to::text AS "effectiveTo", f.evidence_text AS "evidence",
  f.status, f.review_note AS "reviewNote", p.canonical_url || coalesce('#' || c.anchor, '') AS "url"`;

async function withReview(
  action: string,
  entity: "fact" | "conflict",
  id: string,
  update: (db: PoolClient, version: number) => Promise<object>,
) {
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    const state = await db.query<{ active_index_version: number }>(
      "SELECT active_index_version FROM index_state WHERE id = 1 FOR UPDATE",
    );
    const after = await update(db, state.rows[0]!.active_index_version);
    await db.query(
      "UPDATE index_state SET fact_review_revision = fact_review_revision + 1 WHERE id = 1",
    );
    await db.query(
      "INSERT INTO audit_log (actor, action, entity, entity_id, after) VALUES ('admin', $1, $2, $3, $4)",
      [action, entity, id, JSON.stringify(after)],
    );
    await db.query("COMMIT");
    return after;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export function registerFactReviewRoutes(app: FastifyInstance) {
  app.get("/v1/admin/facts", async (req) => {
    const { status, limit } = parseOrThrow(
      z.object({ status: factStatus.default("needs_review"), limit: pageSize }),
      req.query,
    );
    const result = await query(
      `SELECT ${reviewFields}, ${UNRESOLVED_FACT} AS "hasConflict"
       FROM facts f JOIN chunks c ON c.id = f.chunk_id JOIN pages p ON p.id = f.page_id
       WHERE f.index_version = ${activeVersion} AND f.evidence_text IS NOT NULL AND f.status = $1
       ORDER BY product, attribute, p.canonical_url, f.id LIMIT $2`,
      [status, limit],
    );
    return { facts: result.rows };
  });

  app.patch<{ Params: { id: string } }>("/v1/admin/facts/:id", async (req) => {
    const id = parseOrThrow(Id, req.params.id);
    const body = parseOrThrow(
      z.object({ status: z.enum(["ok", "rejected"]), note: Note }).strict(),
      req.body,
    );
    return withReview("fact.review", "fact", id, async (db, version) => {
      const existing = await db.query<{ has_conflict: boolean }>(
        `SELECT ${UNRESOLVED_FACT} AS has_conflict FROM facts f
         WHERE f.id = $1 AND f.index_version = $2 AND f.evidence_text IS NOT NULL`,
        [id, version],
      );
      const fact = existing.rows[0];
      if (!fact) throw new AppError(404, "NOT_FOUND", "Fact is not in the active index");
      if (fact.has_conflict && body.status === "ok") {
        throw new AppError(
          409,
          "CONFLICT",
          "Resolve the related conflict before approving this fact",
        );
      }
      await db.query(
        "UPDATE facts SET status = $2, review_note = $3, reviewed_by = 'admin', reviewed_at = now() WHERE id = $1",
        [id, body.status, body.note],
      );
      return { id, ...body, indexVersion: version };
    });
  });

  app.get("/v1/admin/conflicts", async (req) => {
    const { status, limit } = parseOrThrow(
      z.object({ status: conflictStatus.optional(), limit: pageSize }),
      req.query,
    );
    const result = await query(
      `SELECT k.id, k.product, k.attribute, k.qualifier, k.status, k.resolved_note AS "note",
        jsonb_agg(to_jsonb(candidate) ORDER BY candidate.value, candidate.url) AS facts
       FROM (SELECT * FROM conflicts WHERE index_version = ${activeVersion}
          AND (($1::conflict_status IS NULL AND status IN ('open', 'acknowledged')) OR status = $1)
          ORDER BY detected_at, id LIMIT $2) k
       CROSS JOIN LATERAL (
         SELECT ${reviewFields} FROM facts f JOIN chunks c ON c.id = f.chunk_id
           JOIN pages p ON p.id = f.page_id WHERE f.id = ANY(k.fact_ids)
       ) candidate
       GROUP BY k.id, k.product, k.attribute, k.qualifier, k.status, k.resolved_note
       ORDER BY k.product, k.attribute, k.id`,
      [status ?? null, limit],
    );
    return { conflicts: result.rows };
  });

  app.patch<{ Params: { id: string } }>("/v1/admin/conflicts/:id", async (req) => {
    const id = parseOrThrow(Id, req.params.id);
    const body = parseOrThrow(
      z.discriminatedUnion("status", [
        z.object({ status: z.literal("resolved"), acceptedFactId: Id, note: Note }).strict(),
        z.object({ status: z.literal("acknowledged"), note: Note }).strict(),
        z.object({ status: z.literal("false_positive"), note: Note }).strict(),
      ]),
      req.body,
    );
    return withReview("content-conflict.review", "conflict", id, async (db, version) => {
      const previous = await db.query<{ fact_ids: string[]; status: string }>(
        "SELECT fact_ids, status FROM conflicts WHERE id = $1 AND index_version = $2",
        [id, version],
      );
      const conflict = previous.rows[0];
      if (!conflict) throw new AppError(404, "NOT_FOUND", "Conflict is not in the active index");
      if (!["open", "acknowledged"].includes(conflict.status)) {
        throw new AppError(409, "CONFLICT", "This conflict was already reviewed");
      }
      if (body.status === "resolved") {
        if (!conflict.fact_ids.includes(body.acceptedFactId)) {
          throw new AppError(400, "BAD_REQUEST", "Select a fact from this conflict");
        }
        // Approve passages agreeing with the selected value and retain any
        // previously rejected passage as rejected.
        await db.query(
          `UPDATE facts f SET status = CASE
              WHEN f.id = selected.id THEN 'ok'::fact_status
              WHEN f.value_num = selected.value_num AND f.status <> 'rejected' THEN 'ok'::fact_status
              ELSE 'rejected'::fact_status END,
              review_note = $3, reviewed_by = 'admin', reviewed_at = now()
            FROM facts selected WHERE selected.id = $1 AND f.id = ANY($2::uuid[])`,
          [body.acceptedFactId, conflict.fact_ids, body.note],
        );
      }
      await db.query(
        "UPDATE conflicts SET status = $2, resolved_by = 'admin', resolved_note = $3 WHERE id = $1",
        [id, body.status, body.note],
      );
      return { id, ...body, indexVersion: version };
    });
  });
}
