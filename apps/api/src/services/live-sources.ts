import { PUBLIC_FACT } from "./fact-policy";
import { query } from "../db";

export async function activeCrawl() {
  const result = await query<{
    id: string;
    version: number;
    finished: Date;
    source: "live" | "archive";
  }>(
    `SELECT r.id, r.index_version AS version, coalesce(r.source_captured_at, r.finished_at) AS finished, r.source
       FROM index_state s JOIN crawl_runs r ON r.index_version = s.active_index_version
      WHERE s.id = 1 AND r.status = 'succeeded'`,
  );
  return result.rows[0] ?? null;
}

interface LiveSource {
  id: string;
  title: string;
  url: string;
  pageType: "html" | "pdf";
  section: string;
  chunks: number;
  lastVerified: Date;
  summary: string;
  status: "active";
}

export async function listLiveSources(indexVersion: number, id?: string): Promise<LiveSource[]> {
  const result = await query<LiveSource>(
    `SELECT p.corpus_id AS id, ip.title, p.canonical_url AS url, ip.content_type AS "pageType",
      CASE WHEN ip.content_type = 'pdf' THEN 'Documents' ELSE 'Web pages' END AS section,
      stats.chunks, ip.verified_at AS "lastVerified", left(stats.snippet, 250) AS summary,
      'active' AS status
      FROM crawl_index_pages ip JOIN pages p ON p.id = ip.page_id
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS chunks, min(text) FILTER (WHERE ord = 0) AS snippet
        FROM chunks WHERE index_version = ip.index_version AND page_id = ip.page_id
      ) stats
      WHERE ip.index_version = $1 AND ip.duplicate_of IS NULL AND ($2::text IS NULL OR p.corpus_id = $2)
      ORDER BY ip.title, p.canonical_url`,
    [indexVersion, id ?? null],
  );
  return result.rows;
}

export async function liveSourceChunks(indexVersion: number, id: string) {
  return (
    await query(
      `SELECT c.corpus_id AS id, coalesce(c.heading_path, '') AS heading, coalesce(c.anchor, '') AS anchor, c.text
       FROM chunks c JOIN pages p ON p.id = c.page_id
      WHERE c.index_version = $1 AND p.corpus_id = $2 ORDER BY c.ord`,
      [indexVersion, id],
    )
  ).rows;
}

export async function liveFactCount(indexVersion: number) {
  const result = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM facts f WHERE f.index_version = $1 AND ${PUBLIC_FACT}`,
    [indexVersion],
  );
  return result.rows[0]!.count;
}

export async function liveSourceFacts(indexVersion: number, id: string) {
  return (
    await query(
      `SELECT f.corpus_id AS id, f.product, f.attribute, f.value_text AS value, f.qualifier
     FROM facts f JOIN pages p ON p.id = f.page_id
     WHERE f.index_version = $1 AND p.corpus_id = $2 AND ${PUBLIC_FACT}
     ORDER BY f.product, f.attribute, f.id`,
      [indexVersion, id],
    )
  ).rows;
}
