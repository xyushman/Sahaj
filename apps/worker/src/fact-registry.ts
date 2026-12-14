import { createHash } from "node:crypto";
import type { PoolClient, QueryResult } from "pg";
import { extractFacts } from "./extract-facts";

interface Passage {
  id: string;
  page_id: string;
  corpus_id: string;
  title: string;
  heading: string;
  text: string;
}

export async function indexCrawledFacts(client: PoolClient, version: number, previous: number) {
  let cursor: string | null = null;
  for (;;) {
    const result: QueryResult<Passage> = await client.query<Passage>(
      `SELECT c.id, c.page_id, c.corpus_id, p.title, coalesce(c.heading_path, '') AS heading, c.text
         FROM chunks c JOIN crawl_index_pages p ON p.index_version = c.index_version AND p.page_id = c.page_id
        WHERE c.index_version = $1 AND ($2::uuid IS NULL OR c.id > $2)
        ORDER BY c.id LIMIT 250`,
      [version, cursor],
    );
    if (!result.rows.length) break;
    cursor = result.rows.at(-1)!.id;
    const batch = result.rows.flatMap((row) =>
      extractFacts(row.title, row.heading, row.text).map((fact) => ({
        chunk_id: row.id,
        page_id: row.page_id,
        corpus_id:
          "live-fact." +
          createHash("sha256")
            .update(JSON.stringify([row.corpus_id, fact]))
            .digest("hex"),
        product: fact.product,
        attribute: fact.attribute,
        value_text: fact.value,
        value_num: fact.numeric,
        unit: fact.unit,
        qualifier: fact.qualifier,
        effective_from: fact.effectiveFrom,
        effective_to: fact.effectiveTo,
        evidence_text: fact.evidence,
      })),
    );
    if (!batch.length) continue;

    await client.query(
      `INSERT INTO facts (chunk_id, page_id, index_version, corpus_id, product, attribute, value_text,
          value_num, unit, qualifier, effective_from, effective_to, evidence_text, confidence, status,
          reviewed_at, reviewed_by, review_note)
       SELECT i.chunk_id, i.page_id, $1, i.corpus_id, i.product, i.attribute, i.value_text,
          i.value_num, i.unit, i.qualifier, i.effective_from, i.effective_to, i.evidence_text, 0.75,
          coalesce(prior.status, 'needs_review'), prior.reviewed_at, prior.reviewed_by, prior.review_note
       FROM jsonb_to_recordset($3::jsonb) AS i(chunk_id uuid, page_id uuid, corpus_id text, product text,
         attribute text, value_text text, value_num numeric, unit text, qualifier text, effective_from date,
         effective_to date, evidence_text text)
       LEFT JOIN facts prior ON prior.index_version = $2 AND prior.corpus_id = i.corpus_id
       ON CONFLICT (index_version, corpus_id) DO NOTHING`,
      [version, previous, JSON.stringify(batch)],
    );
  }

  // Only compare the same product, attribute, unit and qualifier with overlapping effective dates.
  // Separate appearances of the same value across different pages do not create a conflict.
  await client.query(
    `WITH viable AS (
       SELECT * FROM facts WHERE index_version = $1 AND evidence_text IS NOT NULL AND status <> 'rejected'
         AND (effective_from IS NULL OR effective_from <= CURRENT_DATE)
         AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
     ), conflicting AS (
       SELECT a.id, a.product, a.attribute, a.qualifier, a.unit FROM viable a WHERE EXISTS (
         SELECT 1 FROM viable b WHERE b.page_id <> a.page_id AND b.product = a.product
           AND b.attribute = a.attribute AND b.unit = a.unit AND b.qualifier IS NOT DISTINCT FROM a.qualifier
           AND b.value_num <> a.value_num
           AND daterange(a.effective_from, a.effective_to, '[]') && daterange(b.effective_from, b.effective_to, '[]')
       )
     )
     INSERT INTO conflicts (index_version, product, attribute, qualifier, fact_ids)
     SELECT $1, product, attribute, qualifier, array_agg(id ORDER BY id)
     FROM conflicting GROUP BY product, attribute, qualifier, unit`,
    [version],
  );
}
