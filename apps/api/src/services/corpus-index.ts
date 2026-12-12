import { createHash } from "node:crypto";
import { CORPUS_FACTS, CORPUS_PAGES, allChunks } from "@sahaj/corpus";
import { ai } from "../ai";
import { getPool } from "../db";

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
      const next = previous + 1;

      const chunkRows = allChunks();
      const vectors = await ai.embeddings.embed(
        chunkRows.map((chunk) => `${chunk.heading} ${chunk.text} ${chunk.keywords.join(" ")}`),
      );

      let chunkIndex = 0;
      for (const page of CORPUS_PAGES) {
        const pageId = uuidFor(page.id);
        const contentHash = sha256(
          `${page.title}\n${page.summary}\n${page.chunks.map((chunk) => chunk.text).join("\n")}`,
        );

        await client.query(
          `INSERT INTO pages (id, canonical_url, title, language, content_type, status, last_seen_at, last_changed_at)
           VALUES ($1, $2, $3, 'en', $4, 'active', now(), now())
           ON CONFLICT (canonical_url) DO UPDATE
             SET title = EXCLUDED.title,
                 content_type = EXCLUDED.content_type,
                 status = 'active',
                 last_seen_at = now()`,
          [pageId, page.url, page.title, page.pageType],
        );

        const version = await client.query<{ id: string }>(
          `INSERT INTO page_versions (page_id, content_hash, extracted_text_len)
           VALUES ($1, $2, $3)
           ON CONFLICT (page_id, content_hash) DO UPDATE SET content_hash = EXCLUDED.content_hash
           RETURNING id`,
          [pageId, contentHash, page.chunks.reduce((sum, chunk) => sum + chunk.text.length, 0)],
        );
        const versionId = version.rows[0]?.id;
        if (!versionId) throw new Error(`Could not create page version for ${page.id}`);

        await client.query("DELETE FROM chunks WHERE page_id = $1 AND index_version = $2", [
          pageId,
          next,
        ]);

        let ord = 0;
        for (const item of page.chunks) {
          const vector = normalizeVector(vectors[chunkIndex] ?? [], 1024);
          chunkIndex += 1;
          await client.query(
            `INSERT INTO chunks
               (id, page_id, page_version_id, index_version, ord, heading_path, anchor, text,
                token_count, tsv, embedding, embedding_model, lang)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
                     to_tsvector('simple', $8), $10::vector, $11, 'en')`,
            [
              uuidFor(item.id),
              pageId,
              versionId,
              next,
              ord,
              item.heading,
              item.anchor,
              item.text,
              item.text.split(/\s+/).length,
              `[${vector.join(",")}]`,
              ai.embeddings.name,
            ],
          );
          ord += 1;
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
        facts: CORPUS_FACTS.length,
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
