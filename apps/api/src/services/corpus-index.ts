import { createHash } from "node:crypto";
import { CORPUS_FACTS, CORPUS_PAGES, allChunks } from "@sahaj/corpus";
import { ai, curatedEmbeddingModelId } from "../ai";
import { getPool } from "../db";
import { AppError } from "../lib/errors";

export interface ReindexReport {
  mode: "postgres" | "corpus";
  indexVersion: number;
  pages: number;
  chunks: number;
  facts: number;
  tookMs: number;
  message: string;
}

/**
 * Ingests the curated public-content snapshot into Postgres as a new index
 * version. The previous version stays queryable until the swap at the end, so
 * retrieval never reads a half-written index.
 */
export async function reindexCorpus(): Promise<ReindexReport> {
  const startedAt = Date.now();
  const pages = CORPUS_PAGES.length;
  const chunks = allChunks().length;

  try {
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const state = await client.query<{ active_index_version: number }>(
        "SELECT active_index_version FROM index_state WHERE id = 1 FOR UPDATE",
      );
      const previous = state.rows[0]?.active_index_version ?? 0;
      const allocation = await client.query<{ version: number }>(
        "SELECT nextval('index_version_sequence')::integer AS version",
      );
      const next = allocation.rows[0]!.version;

      const chunkRows = allChunks();
      const pageTitles = new Map(CORPUS_PAGES.map((page) => [page.id, page.title]));
      const vectors = await ai.embeddings.embed(
        chunkRows.map(
          (chunk) =>
            `${pageTitles.get(chunk.pageId) ?? ""} ${chunk.heading} ${chunk.text} ${chunk.keywords.join(" ")}`,
        ),
      );

      // A retried build must not inherit rows from the failed attempt.
      await client.query("DELETE FROM facts WHERE index_version = $1", [next]);
      await client.query("DELETE FROM chunks WHERE index_version = $1", [next]);

      let chunkIndex = 0;
      let insertedFacts = 0;
      for (const page of CORPUS_PAGES) {
        const contentHash = sha256(
          `${page.title}\n${page.summary}\n${page.chunks.map((chunk) => chunk.text).join("\n")}`,
        );

        const pageRow = await client.query<{ id: string }>(
          `INSERT INTO pages
             (id, corpus_id, canonical_url, title, language, content_type, status, last_seen_at, last_changed_at)
           VALUES ($1, $2, $3, $4, 'en', $5, 'active', now(), now())
           ON CONFLICT (canonical_url) DO UPDATE
             SET corpus_id = EXCLUDED.corpus_id,
                 title = EXCLUDED.title,
                 content_type = EXCLUDED.content_type,
                 status = 'active',
                 last_seen_at = now()
           RETURNING id`,
          [uuidFor(page.id), page.id, page.url, page.title, page.pageType],
        );
        const pageId = pageRow.rows[0]?.id ?? uuidFor(page.id);
        const pageVersion = await client.query<{ id: string }>(
          `INSERT INTO page_versions (page_id, content_hash, extracted_text_len)
           VALUES ($1, $2, $3)
           ON CONFLICT (page_id, content_hash) DO UPDATE SET content_hash = EXCLUDED.content_hash
           RETURNING id`,
          [pageId, contentHash, page.chunks.reduce((sum, chunk) => sum + chunk.text.length, 0)],
        );
        const versionId = pageVersion.rows[0]?.id;
        if (!versionId) throw new Error(`Could not create page version for ${page.id}`);

        const chunkIds = new Map<string, string>();
        let ord = 0;
        for (const item of page.chunks) {
          const vector = normalizeVector(vectors[chunkIndex] ?? [], 1024);
          chunkIndex += 1;
          const chunkId = uuidFor(`${item.id}:v${next}`);
          chunkIds.set(item.id, chunkId);
          await client.query(
            `INSERT INTO chunks
               (id, page_id, page_version_id, index_version, corpus_id, ord, heading_path, anchor,
                text, token_count, tsv, embedding, embedding_model, lang)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                     setweight(to_tsvector('simple', $11), 'A') ||
                     setweight(to_tsvector('simple', $12), 'B') ||
                     setweight(to_tsvector('simple', $9), 'C'),
                     $13::vector, $14, 'en')`,
            [
              chunkId,
              pageId,
              versionId,
              next,
              item.id,
              ord,
              item.heading,
              item.anchor,
              item.text,
              item.text.split(/\s+/).length,
              `${item.heading} ${item.keywords.join(" ")}`,
              page.title,
              `[${vector.join(",")}]`,
              curatedEmbeddingModelId,
            ],
          );
          ord += 1;
        }

        for (const fact of CORPUS_FACTS) {
          if (fact.pageId !== page.id) continue;
          const chunkId = chunkIds.get(fact.chunkId);
          if (!chunkId) continue;
          await client.query(
            `INSERT INTO facts
               (id, page_id, chunk_id, index_version, corpus_id, product, attribute, value_text,
                value_num, unit, qualifier, effective_from, confidence, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0.95, 'ok')
             ON CONFLICT (index_version, corpus_id) DO NOTHING`,
            [
              uuidFor(`${fact.id}:v${next}`),
              pageId,
              chunkId,
              next,
              fact.id,
              fact.product,
              fact.attribute,
              fact.value,
              fact.valueNum ?? null,
              fact.unit ?? null,
              fact.qualifier ?? null,
              fact.effectiveFrom ?? null,
            ],
          );
          insertedFacts += 1;
        }
      }

      await client.query(
        `UPDATE index_state
            SET active_index_version = $1,
                previous_index_version = $2,
                updated_at = now(),
                updated_by = 'admin.reindex'
          WHERE id = 1`,
        [next, previous],
      );

      await client.query(
        `INSERT INTO audit_log (actor, action, entity, entity_id, after)
         VALUES ('admin', 'index.reindex', 'index_state', $1, $2)`,
        [
          String(next),
          JSON.stringify({ pages, chunks, previous, next, embeddingModel: ai.embeddings.name }),
        ],
      );

      await client.query("COMMIT");

      return {
        mode: "postgres",
        indexVersion: next,
        pages,
        chunks,
        facts: insertedFacts,
        tookMs: Date.now() - startedAt,
        message: "Index rebuilt and swapped atomically.",
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    const detail = describeDbError(error);
    return {
      mode: "corpus",
      indexVersion: 1,
      pages,
      chunks,
      facts: CORPUS_FACTS.length,
      tookMs: Date.now() - startedAt,
      message: `Postgres unavailable (${detail}); the in-process corpus index remains active.`,
    };
  }
}

export interface RollbackReport {
  mode: "postgres" | "corpus";
  from: number;
  to: number;
  chunks: number;
  tookMs: number;
  message: string;
}

/**
 * Flips the active index pointer back to the previous version in one
 * transaction. The rolled-back version stays on disk, so this is reversible
 * and takes a single update rather than a rebuild.
 */
export async function rollbackIndex(): Promise<RollbackReport> {
  const startedAt = Date.now();
  const client = await getPool().connect();

  try {
    await client.query("BEGIN");
    const state = await client.query<{
      active_index_version: number;
      previous_index_version: number | null;
    }>(
      `SELECT active_index_version, previous_index_version
         FROM index_state
        WHERE id = 1
        FOR UPDATE`,
    );
    const row = state.rows[0];
    if (!row) throw new AppError(409, "CONFLICT", "The index pointer has not been initialised.");
    if (!row.previous_index_version) {
      throw new AppError(409, "CONFLICT", "There is no previous index version to restore.");
    }

    const target = row.previous_index_version;
    const chunks = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM chunks WHERE index_version = $1",
      [target],
    );
    if (Number(chunks.rows[0]?.count ?? 0) === 0) {
      throw new AppError(409, "CONFLICT", `Index version ${target} has no chunks.`);
    }

    await client.query(
      `UPDATE index_state
          SET active_index_version = $1,
              previous_index_version = $2,
              updated_at = now(),
              updated_by = 'admin.rollback'
        WHERE id = 1`,
      [target, row.active_index_version],
    );

    await client.query(
      `INSERT INTO audit_log (actor, action, entity, entity_id, after)
       VALUES ('admin', 'index.rollback', 'index_state', $1, $2)`,
      [String(target), JSON.stringify({ from: row.active_index_version, to: target })],
    );

    await client.query("COMMIT");

    return {
      mode: "postgres",
      from: row.active_index_version,
      to: target,
      chunks: Number(chunks.rows[0]?.count ?? 0),
      tookMs: Date.now() - startedAt,
      message: `Index pointer rolled back from v${row.active_index_version} to v${target}.`,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function describeDbError(error: unknown): string {
  if (error instanceof AggregateError) {
    const first = error.errors[0] as { code?: unknown; message?: unknown } | undefined;
    if (first) {
      if (typeof first.code === "string" && first.code.length > 0) return first.code;
      if (typeof first.message === "string" && first.message.length > 0) return first.message;
    }
    return "connection refused";
  }
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    return error.message || code || error.name || "connection refused";
  }
  return "unknown error";
}

export function uuidFor(value: string): string {
  const hex = createHash("sha256").update(value).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeVector(vector: number[], dimensions: number): number[] {
  const out = new Array<number>(dimensions).fill(0);
  for (let i = 0; i < Math.min(vector.length, dimensions); i += 1) out[i] = vector[i] ?? 0;
  return out;
}
