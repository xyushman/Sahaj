import type { PoolClient } from "pg";

export type StaleReason =
  "not_in_sitemap" | "http_4xx" | "old_lastmod" | "past_effective_date" | "content_conflict";

export const STALE_REASONS: readonly StaleReason[] = [
  "not_in_sitemap",
  "http_4xx",
  "old_lastmod",
  "past_effective_date",
  "content_conflict",
];

/**
 * Materialise Content Health findings for a freshly published index version.
 *
 * The live crawler records per-run facts (redirects, duplicates, missing
 * pages) in crawl_findings. This function maintains the standing stale
 * register *for one index version*: pages dropped from the sitemap, pages
 * whose sitemap lastmod is too old, open fact conflicts touching the page,
 * and pages whose approved facts have all passed their effective window.
 *
 * Findings are keyed by index_version, so rollback shows the register for
 * the version being served rather than the one that was replaced. Findings
 * that no longer hold are removed; standing ones keep their detected_at.
 */
export async function refreshStaleFindings(
  client: PoolClient,
  indexVersion: number,
  previousVersion: number,
  staleAfterMs: number,
  now: Date = new Date(),
): Promise<Record<StaleReason, number>> {
  const current = await client.query<{ page_id: string }>(
    "SELECT page_id FROM crawl_index_pages WHERE index_version = $1",
    [indexVersion],
  );
  const currentIds = current.rows.map((row) => row.page_id);
  const staleCutoff = new Date(now.getTime() - staleAfterMs);

  const findings = new Map<string, Set<StaleReason>>();
  const add = (pageId: string, reason: StaleReason) => {
    const set = findings.get(pageId) ?? new Set<StaleReason>();
    set.add(reason);
    findings.set(pageId, set);
  };

  // 1. Pages that were in the previous active version but are absent now,
  //    plus pages already recorded missing from the previous version that
  //    have not come back.
  if (previousVersion > 0) {
    const dropped = await client.query<{ page_id: string }>(
      `SELECT ip.page_id FROM crawl_index_pages ip
       WHERE ip.index_version = $1
         AND NOT (ip.page_id = ANY($2::uuid[]))`,
      [previousVersion, currentIds],
    );
    for (const row of dropped.rows) add(row.page_id, "not_in_sitemap");
    const carried = await client.query<{ page_id: string }>(
      `SELECT page_id FROM stale_findings
       WHERE index_version = $1 AND reason = 'not_in_sitemap'
         AND NOT (page_id = ANY($2::uuid[]))`,
      [previousVersion, currentIds],
    );
    for (const row of carried.rows) add(row.page_id, "not_in_sitemap");
  }

  // 2. Pages whose sitemap lastmod is older than the staleness window.
  if (currentIds.length > 0) {
    const old = await client.query<{ page_id: string }>(
      `SELECT page_id FROM crawl_index_pages
       WHERE index_version = $1 AND sitemap_lastmod IS NOT NULL AND sitemap_lastmod < $2`,
      [indexVersion, staleCutoff],
    );
    for (const row of old.rows) add(row.page_id, "old_lastmod");
  }

  // 3. Pages touched by an unresolved fact conflict in this version.
  if (currentIds.length > 0) {
    const conflicts = await client.query<{ page_id: string }>(
      `SELECT DISTINCT f.page_id
       FROM conflicts c CROSS JOIN LATERAL unnest(c.fact_ids) AS fid(id)
       JOIN facts f ON f.id = fid.id
       WHERE c.index_version = $1 AND c.status = 'open'
         AND f.page_id = ANY($2::uuid[])`,
      [indexVersion, currentIds],
    );
    for (const row of conflicts.rows) add(row.page_id, "content_conflict");
  }

  // 4. Pages where every approved fact in the version has passed its
  //    effective window. A page with a fact that has no end date, or one
  //    still in range, is not stale on this basis.
  if (currentIds.length > 0) {
    const expired = await client.query<{ page_id: string }>(
      `SELECT f.page_id
       FROM facts f
       WHERE f.index_version = $1 AND f.page_id = ANY($2::uuid[])
         AND f.status = 'ok'
       GROUP BY f.page_id
       HAVING bool_and(f.effective_to IS NOT NULL AND f.effective_to < $3::date)`,
      [indexVersion, currentIds, now],
    );
    for (const row of expired.rows) add(row.page_id, "past_effective_date");
  }

  // Replace this version's register. Kept rows retain detected_at.
  const existing = await client.query<{ id: string; page_id: string; reason: StaleReason }>(
    "SELECT id, page_id, reason FROM stale_findings WHERE index_version = $1",
    [indexVersion],
  );
  const keep = new Set<string>();
  for (const row of existing.rows) {
    if (findings.get(row.page_id)?.has(row.reason)) keep.add(row.id);
  }
  for (const row of existing.rows) {
    if (!keep.has(row.id)) {
      await client.query("DELETE FROM stale_findings WHERE id = $1", [row.id]);
    }
  }
  for (const [pageId, reasons] of findings) {
    for (const reason of reasons) {
      await client.query(
        `INSERT INTO stale_findings (index_version, page_id, reason, status)
         VALUES ($1, $2, $3::stale_reason, 'open')
         ON CONFLICT (index_version, page_id, reason) DO NOTHING`,
        [indexVersion, pageId, reason],
      );
    }
  }

  const counts: Record<StaleReason, number> = {
    not_in_sitemap: 0,
    http_4xx: 0,
    old_lastmod: 0,
    past_effective_date: 0,
    content_conflict: 0,
  };
  for (const reasons of findings.values()) {
    for (const reason of reasons) counts[reason] += 1;
  }
  return counts;
}
