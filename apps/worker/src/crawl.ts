import { createHash } from "node:crypto";
import type { ContentArchive } from "./archive";
import { indexCrawledFacts } from "./fact-registry";
import type { Pool, PoolClient } from "pg";
import {
  allowedByRules,
  CrawlFetchError,
  discover,
  fetchPublic,
  normalizeUrl,
  robotsPolicy,
  type Candidate,
  type UrlRule,
} from "./discovery";
import { documentHash, extractDocument, makePassages, type Document } from "./extract";
import { refreshStaleFindings } from "./stale";

/** Sitemap lastmod older than this marks a page stale (180 days). */
export const DEFAULT_STALE_AFTER_MS = 180 * 24 * 60 * 60 * 1000;

export type CrawlConfig = {
  hosts: readonly string[];
  sitemaps: readonly string[];
  maxPages: number;
  requestIntervalMs: number;
  embeddingModel: string;
  embed: (texts: string[]) => Promise<number[][]>;
  fetcher?: typeof fetch;
  archive?: ContentArchive;
  /** Accept http and an explicit port for these hosts. Fixture use only. */
  allowInsecure?: boolean;
  /** How old a sitemap lastmod may be before Content Health calls it stale. */
  staleAfterMs?: number;
};

interface Run {
  id: string;
  mode: "incremental" | "full";
  index_version: number;
  requested_urls: string[] | null;
}

interface PreviousPage {
  url: string;
  hash: string;
  can_reuse: boolean;
}

export const MAX_PAGE_BYTES = 20 * 1024 * 1024;

export async function runCrawlQueueOnce(
  pool: Pool,
  config: CrawlConfig,
  runId?: string,
): Promise<boolean> {
  if (Boolean(config.archive) !== Boolean(runId))
    throw new Error("Archive imports require a specific run ID");
  const client = await pool.connect();
  let held = false;
  try {
    const lock = await client.query<{ held: boolean }>(
      "SELECT pg_try_advisory_lock(741102) AS held",
    );
    held = lock.rows[0]!.held;
    if (!held) return false;
    await client.query(
      `UPDATE crawl_jobs j SET status = 'failed', finished_at = now(), last_error = 'Worker interrupted'
        FROM crawl_runs r WHERE j.run_id = r.id AND j.status = 'fetching' AND r.status = 'running'`,
    );
    await client.query(
      "UPDATE crawl_runs SET status = 'failed', finished_at = now(), error_summary = 'Worker interrupted' WHERE status = 'running'",
    );
    const claim = await client.query<Run>(
      `UPDATE crawl_runs SET status = 'running', started_at = now(),
        index_version = nextval('index_version_sequence')::integer
       WHERE id = (SELECT id FROM crawl_runs WHERE status = 'queued'
         AND (($1::uuid IS NULL AND source = 'live') OR ($1 = id AND source = 'archive'))
         ORDER BY created_at, id LIMIT 1)
       RETURNING id, mode, index_version, requested_urls`,
      [runId ?? null],
    );
    const run = claim.rows[0];
    if (!run) return false;
    try {
      await crawl(client, run, config);
    } catch (error) {
      await client.query(
        "UPDATE crawl_runs SET status = 'failed', finished_at = now(), error_summary = $2 WHERE id = $1",
        [run.id, message(error)],
      );
      console.warn(`[crawler] run ${run.id}: ${message(error)}`);
    }
    return true;
  } finally {
    let discard = false;
    if (held) {
      try {
        await client.query("SELECT pg_advisory_unlock(741102)");
      } catch {
        discard = true;
      }
    }
    client.release(discard);
  }
}

async function crawl(client: PoolClient, run: Run, config: CrawlConfig): Promise<void> {
  const lock = await client.query<{ active: number; live: boolean }>(
    `SELECT active_index_version AS active, EXISTS (
       SELECT 1 FROM crawl_runs r WHERE r.index_version = active_index_version AND r.status = 'succeeded'
     ) AS live FROM index_state WHERE id = 1`,
  );
  const base = lock.rows[0]!;
  if (run.requested_urls && !base.live)
    throw new Error("Publish a site-wide crawl before refreshing individual URLs");

  let lastRequest = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const delay = lastRequest + config.requestIntervalMs - Date.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    lastRequest = Date.now();
    return (config.archive?.fetcher ?? config.fetcher ?? fetch)(input, init);
  };

  const robots = new Map<string, (url: string) => boolean>();
  for (const host of config.archive ? [] : config.hosts) {
    try {
      const origin =
        config.allowInsecure && config.sitemaps[0]
          ? new URL(config.sitemaps[0]).origin
          : `https://${host}`;
      const resource = await fetchPublic(`${origin}/robots.txt`, {
        hosts: config.hosts,
        maxBytes: 512_000,
        fetcher,
        allowInsecure: config.allowInsecure,
      });
      robots.set(host, robotsPolicy(new TextDecoder().decode(resource.body)));
    } catch (error) {
      if (error instanceof CrawlFetchError && [404, 410].includes(error.status ?? 0)) {
        robots.set(host, () => true);
      } else if (config.sitemaps.some((url) => new URL(url).hostname === host)) {
        throw error;
      }
    }
  }

  const { rows: rules } = await client.query<UrlRule>("SELECT kind, pattern FROM url_rules");
  const archivedUrls = config.archive
    ? new Set(config.archive.candidates.map(({ url }) => url))
    : null;
  const permitted = (url: string) =>
    allowedByRules(url, rules) &&
    (archivedUrls?.has(url) ?? robots.get(new URL(url).hostname)?.(url) ?? false);
  const discovery = config.archive
    ? { pages: config.archive.candidates.filter(({ url }) => permitted(url)), truncated: false }
    : run.requested_urls
      ? {
          pages: run.requested_urls.flatMap((raw) => {
            const url = normalizeUrl(raw, config.hosts, undefined, config.allowInsecure);
            return url && permitted(url) ? [{ url, lastmod: null }] : [];
          }),
          truncated: false,
        }
      : await discover(
          config.sitemaps,
          config.hosts,
          permitted,
          config.maxPages,
          fetcher,
          config.allowInsecure,
        );
  if (discovery.truncated)
    throw new Error("Sitemap exceeds CRAWL_MAX_PAGES. Raise the limit before publishing.");
  if (!discovery.pages.length) throw new Error("No allowlisted pages discovered");

  const prior = new Map<string, PreviousPage>();
  if (base.live) {
    const result = await client.query<PreviousPage>(
      `SELECT p.canonical_url AS url, v.content_hash AS hash, EXISTS (
          SELECT 1 FROM chunks c WHERE c.index_version = $1 AND c.page_id = p.id AND c.embedding_model = $2
        ) AS can_reuse
       FROM crawl_index_pages ip JOIN pages p ON p.id = ip.page_id
       JOIN page_versions v ON v.id = ip.page_version_id WHERE ip.index_version = $1`,
      [base.active, config.embeddingModel],
    );
    result.rows.forEach((item) => prior.set(item.url, item));
  }

  const pending = new Map(discovery.pages.map((page) => [page.url, page]));
  const done = new Set<string>();
  const hashes = new Map<string, { id: string; url: string }>();
  let changed = 0;
  let unchanged = 0;
  let failed = 0;
  let transient = 0;
  let processed = 0;
  let linkedTruncated = false;

  for (const candidate of pending.values()) {
    const { rows: jobs } = await client.query<{ id: string }>(
      `INSERT INTO crawl_jobs(run_id, url, status, attempts, sitemap_lastmod)
       VALUES ($1, $2, 'fetching', 1, $3) RETURNING id`,
      [run.id, candidate.url, candidate.lastmod],
    );
    const id = jobs[0]!.id;
    let resource: Awaited<ReturnType<typeof fetchPublic>> | undefined;
    try {
      resource = await fetchPublic(candidate.url, {
        hosts: config.hosts,
        allowed: permitted,
        maxBytes: MAX_PAGE_BYTES,
        fetcher,
        allowInsecure: config.allowInsecure,
      });
      if (resource.chain.length > 1) {
        await finding(client, run.id, candidate.url, "redirect", resource.chain.join(" → "));
      }
      if (!done.has(resource.url)) {
        const document = await extractDocument(resource.body, resource.contentType, resource.url);
        if (!document.sections.length) throw new Error("No extractable text");
        for (const href of document.links) {
          const url = normalizeUrl(href, config.hosts, resource.url, config.allowInsecure);
          if (!url || !permitted(url) || pending.has(url) || run.requested_urls) continue;
          if (pending.size >= config.maxPages) {
            linkedTruncated = true;
            continue;
          }
          pending.set(url, { url, lastmod: null, linked: true });
        }
        const hash = documentHash(document);
        const duplicate = hashes.get(hash);
        const isUnchanged = prior.get(resource.url)?.hash === hash;
        const pageId = await stagePage(client, {
          run,
          document,
          hash,
          duplicate: duplicate?.id,
          candidate,
          url: resource.url,
          baseVersion: base.active,
          reuse:
            run.mode === "incremental" &&
            isUnchanged &&
            prior.get(resource.url)?.can_reuse === true,
          config,
        });
        if (duplicate) await finding(client, run.id, resource.url, "duplicate", duplicate.url);
        else hashes.set(hash, { id: pageId, url: resource.url });
        if (isUnchanged) unchanged += 1;
        else changed += 1;
        done.add(resource.url);
      }
      await client.query(
        `UPDATE crawl_jobs SET status = 'done', http_status = $2, final_url = $3, redirect_chain = $4,
         finished_at = now() WHERE id = $1`,
        [id, resource.status, resource.url, resource.chain],
      );
    } catch (error) {
      failed += 1;
      const status = error instanceof CrawlFetchError ? error.status : resource?.status;
      const gone = status === 404 || status === 410;
      if (!gone) transient += 1;
      const chain = error instanceof CrawlFetchError ? error.chain : (resource?.chain ?? []);
      await client.query(
        `UPDATE crawl_jobs SET status = 'failed', http_status = $2, last_error = $3, finished_at = now(),
         final_url = $4, redirect_chain = $5 WHERE id = $1`,
        [id, status ?? null, message(error), chain.at(-1) ?? null, chain],
      );
      await finding(
        client,
        run.id,
        candidate.url,
        status && status >= 400 && status < 500 ? "http_4xx" : "fetch_failed",
        message(error),
      );
    }
    processed += 1;
    if (processed % 25 === 0) {
      await client.query(
        "UPDATE crawl_runs SET pages_seen = $2, pages_changed = $3, pages_unchanged = $4, pages_failed = $5 WHERE id = $1",
        [run.id, processed, changed, unchanged, failed],
      );
    }
  }

  await client.query(
    "UPDATE crawl_runs SET pages_seen = $2, pages_changed = $3, pages_unchanged = $4, pages_failed = $5 WHERE id = $1",
    [run.id, pending.size, changed, unchanged, failed],
  );
  if (linkedTruncated || transient || (!done.size && !run.requested_urls)) {
    await client.query(
      `UPDATE crawl_runs SET status = 'partial', finished_at = now(), error_summary = $2 WHERE id = $1`,
      [run.id, "The crawl did not complete cleanly. The active index was retained."],
    );
    return;
  }

  if (run.requested_urls) {
    await retainOtherPages(client, run, base.active, [...new Set([...pending.keys(), ...done])]);
  } else {
    for (const url of config.archive ? [] : prior.keys()) {
      if (!done.has(url) && !pending.has(url))
        await finding(client, run.id, url, "not_in_sitemap", null);
    }
  }
  await publish(client, run, base.active, config.staleAfterMs);
}

interface StagedPage {
  run: Run;
  document: Document;
  hash: string;
  duplicate: string | undefined;
  candidate: Candidate;
  url: string;
  baseVersion: number;
  reuse: boolean;
  config: CrawlConfig;
}

async function stagePage(client: PoolClient, input: StagedPage): Promise<string> {
  const { run, document, url, hash, duplicate, candidate, baseVersion, reuse, config } = input;
  const passages = duplicate || reuse ? [] : makePassages(document);
  const rows: Array<{
    ord: number;
    heading: string;
    anchor: string | null;
    text: string;
    tokens: number;
    vector: string;
  }> = [];
  for (let offset = 0; offset < passages.length; offset += 32) {
    const group = passages.slice(offset, offset + 32);
    const vectors = await config.embed(group.map(({ heading, text }) => `${heading}\n${text}`));
    if (vectors.length !== group.length)
      throw new Error("Embedding provider returned an incomplete batch");
    group.forEach((passage, index) => {
      const vector = vectors[index]!;
      if (
        vector.length !== 1024 ||
        !vector.every(Number.isFinite) ||
        !vector.some((value) => value !== 0)
      ) {
        throw new Error("Expected a nonzero 1024-dimensional embedding");
      }
      rows.push({
        ...passage,
        ord: offset + index,
        tokens: passage.text.split(/\s+/u).length,
        vector: `[${vector.join(",")}]`,
      });
    });
  }

  await client.query("BEGIN");
  try {
    const { rows: pages } = await client.query<{ id: string }>(
      `INSERT INTO pages (canonical_url, title, content_type, language, corpus_id)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (canonical_url) DO UPDATE
       SET corpus_id = COALESCE(pages.corpus_id, EXCLUDED.corpus_id) RETURNING id`,
      [
        url,
        document.title,
        document.kind,
        document.lang,
        `crawl-${createHash("sha256").update(url).digest("hex").slice(0, 24)}`,
      ],
    );
    const pageId = pages[0]!.id;
    await client.query(
      `INSERT INTO page_versions (page_id, content_hash, extracted_text_len, crawl_run_id)
       VALUES ($1, $2, $3, $4) ON CONFLICT (page_id, content_hash) DO NOTHING`,
      [
        pageId,
        hash,
        document.sections.reduce((sum, section) => sum + section.text.length, 0),
        run.id,
      ],
    );
    const { rows: versions } = await client.query<{ id: string }>(
      "SELECT id FROM page_versions WHERE page_id = $1 AND content_hash = $2",
      [pageId, hash],
    );
    const versionId = versions[0]!.id;
    await client.query(
      `INSERT INTO crawl_index_pages (index_version, page_id, page_version_id, title, content_type, language,
        sitemap_lastmod, linked, duplicate_of, verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now()))`,
      [
        run.index_version,
        pageId,
        versionId,
        document.title,
        document.kind,
        document.lang,
        candidate.lastmod,
        candidate.linked ?? false,
        duplicate ?? null,
        config.archive?.capturedAt ?? null,
      ],
    );
    if (duplicate) {
      await client.query("COMMIT");
      return pageId;
    }
    if (reuse) {
      await copyChunks(client, run.index_version, baseVersion, [pageId]);
    } else {
      await client.query(
        `INSERT INTO chunks (page_id, page_version_id, index_version, corpus_id, ord, heading_path, anchor, text,
          token_count, tsv, embedding, embedding_model, lang)
         SELECT $1::uuid, $2, $3, 'live.' || $1::uuid::text || '.' || r.ord, r.ord, r.heading, r.anchor, r.text,
          r.tokens, to_tsvector('simple', r.heading || ' ' || r.text), r.vector::vector, $4, $5
         FROM jsonb_to_recordset($6::jsonb) AS r(ord integer, heading text, anchor text, text text, tokens integer, vector text)`,
        [
          pageId,
          versionId,
          run.index_version,
          config.embeddingModel,
          document.lang,
          JSON.stringify(rows),
        ],
      );
    }
    await client.query("COMMIT");
    return pageId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function copyChunks(
  client: PoolClient,
  version: number,
  baseVersion: number,
  ids: string[],
): Promise<void> {
  await client.query(
    `INSERT INTO chunks (page_id, page_version_id, index_version, corpus_id, ord, heading_path, anchor, text,
        token_count, tsv, embedding, embedding_model, lang)
      SELECT page_id, page_version_id, $1, corpus_id, ord, heading_path, anchor, text,
        token_count, tsv, embedding, embedding_model, lang
      FROM chunks WHERE index_version = $2 AND page_id = ANY($3::uuid[])`,
    [version, baseVersion, ids],
  );
}

async function retainOtherPages(
  client: PoolClient,
  run: Run,
  baseVersion: number,
  refreshed: string[],
): Promise<void> {
  const rows = await client.query<{ page_id: string }>(
    `INSERT INTO crawl_index_pages (index_version, page_id, page_version_id, title, content_type,
       language, verified_at, sitemap_lastmod, linked, duplicate_of)
     SELECT $1, ip.page_id, ip.page_version_id, ip.title, ip.content_type,
       ip.language, ip.verified_at, ip.sitemap_lastmod, ip.linked, ip.duplicate_of
     FROM crawl_index_pages ip JOIN pages p ON p.id = ip.page_id
     WHERE ip.index_version = $2 AND NOT(p.canonical_url = ANY($3::text[]))
     RETURNING page_id`,
    [run.index_version, baseVersion, refreshed],
  );
  await copyChunks(
    client,
    run.index_version,
    baseVersion,
    rows.rows.map((row) => row.page_id),
  );
}

async function publish(
  client: PoolClient,
  run: Run,
  baseVersion: number,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
): Promise<void> {
  await client.query("BEGIN");
  try {
    // Hold the same pointer lock as fact review so an approval cannot be
    // skipped by a concurrent publication of a new generation.
    const active = await client.query<{ active_index_version: number }>(
      "SELECT active_index_version FROM index_state WHERE id = 1 FOR UPDATE",
    );
    if (active.rows[0]?.active_index_version !== baseVersion) {
      throw new Error("Index activation blocked: base pointer changed");
    }
    await indexCrawledFacts(client, run.index_version, baseVersion);

    const pointer = await client.query(
      `UPDATE index_state SET active_index_version = $1, previous_index_version = NULLIF($2, 0),
         updated_at = now(), updated_by = 'worker.crawl'
       WHERE id = 1 AND active_index_version = $2 AND EXISTS (SELECT 1 FROM chunks WHERE index_version = $1)`,
      [run.index_version, baseVersion],
    );
    if (!pointer.rowCount)
      throw new Error("Index activation blocked: base pointer changed or index is empty");
    await refreshStaleFindings(client, run.index_version, baseVersion, staleAfterMs);
    await client.query(
      `UPDATE crawl_runs SET status = 'succeeded', finished_at = now(),
        chunks_written = (SELECT count(*) FROM chunks WHERE index_version = $2),
        pages_indexed = (SELECT count(*) FROM crawl_index_pages WHERE index_version = $2 AND duplicate_of IS NULL),
        pages_duplicate = (SELECT count(*) FROM crawl_index_pages WHERE index_version = $2 AND duplicate_of IS NOT NULL)
       WHERE id = $1`,
      [run.id, run.index_version],
    );
    await client.query(
      `INSERT INTO audit_log (actor, action, entity, entity_id, before, after)
       VALUES ('worker', 'index.crawl.publish', 'index_state', $1, $2::jsonb, $3::jsonb)`,
      [
        String(run.index_version),
        JSON.stringify({ indexVersion: baseVersion }),
        JSON.stringify({ indexVersion: run.index_version, runId: run.id }),
      ],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function finding(
  client: PoolClient,
  runId: string,
  url: string,
  kind: string,
  detail: string | null,
): Promise<void> {
  await client.query(
    "INSERT INTO crawl_findings (run_id, url, kind, detail) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
    [runId, url, kind, detail],
  );
}

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}
