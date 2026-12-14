import { open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import type { Pool } from "pg";
import { AU_HOSTS, normalizeUrl, type Candidate } from "./discovery";
import { MAX_PAGE_BYTES, runCrawlQueueOnce, type CrawlConfig } from "./crawl";

interface ArchiveEntry {
  url: string;
  file: string;
  type: "html" | "pdf";
}

interface ArchiveManifest {
  version: 1;
  label: string;
  capturedAt: string;
  pages: ArchiveEntry[];
}

export interface ContentArchive {
  label: string;
  capturedAt: string;
  candidates: Candidate[];
  fetcher: typeof fetch;
}

async function readInside(root: string, file: string, limit: number): Promise<Buffer> {
  if (
    file.length > 1024 ||
    isAbsolute(file) ||
    file.includes("\\") ||
    file.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error("Archive paths must be relative files inside the bundle");
  }
  const path = await realpath(join(root, file));
  const location = relative(root, path);
  if (!location || isAbsolute(location) || location.startsWith("../")) {
    throw new Error("Archive file resolves outside the bundle");
  }
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size === 0 || info.size > limit) {
      throw new Error("Archive file is empty, unsupported or exceeds the byte limit");
    }
    const data = Buffer.alloc(info.size);
    const { bytesRead } = await handle.read(data, 0, data.length, 0);
    if (bytesRead !== data.length || (await handle.stat()).size !== info.size) {
      throw new Error("Archive file changed during import");
    }
    return data;
  } finally {
    await handle.close();
  }
}

export async function openContentArchive(
  directory: string,
  maxPages: number,
): Promise<ContentArchive> {
  const root = await realpath(directory);
  const manifest = JSON.parse(
    (await readInside(root, "manifest.json", 8 * 1024 * 1024)).toString("utf8"),
  ) as Partial<ArchiveManifest> | null;
  if (
    !manifest ||
    manifest.version !== 1 ||
    typeof manifest.label !== "string" ||
    !manifest.label.trim() ||
    manifest.label.length > 100 ||
    typeof manifest.capturedAt !== "string" ||
    !Array.isArray(manifest.pages) ||
    !manifest.pages.length ||
    manifest.pages.length > maxPages
  ) {
    throw new Error(
      "A version 1 manifest requires a label, a capture timestamp and an in-limit page inventory",
    );
  }
  const timestamp = Date.parse(manifest.capturedAt);
  if (
    !/^\d{4}-\d{2}-\d{2}T/iu.test(manifest.capturedAt) ||
    !Number.isFinite(timestamp) ||
    timestamp > Date.now()
  ) {
    throw new Error("Archive capture time must be an ISO timestamp in the past");
  }
  const pages = new Map<string, ArchiveEntry>();
  for (const entry of manifest.pages) {
    if (
      !entry ||
      typeof entry.url !== "string" ||
      typeof entry.file !== "string" ||
      (entry.type !== "html" && entry.type !== "pdf")
    )
      throw new Error("Invalid archive page entry");
    const url = normalizeUrl(entry.url, AU_HOSTS);
    if (!url || pages.has(url)) throw new Error("Archive URLs must be unique public AU Bank pages");
    pages.set(url, entry);
  }

  return {
    label: manifest.label.trim(),
    capturedAt: new Date(timestamp).toISOString(),
    candidates: [...pages.keys()].map((url) => ({ url, lastmod: null })),
    fetcher: async (input) => {
      const url = String(input);
      const entry = pages.get(url);
      if (!entry) return new Response(null, { status: 404 });
      const data = await readInside(root, entry.file, MAX_PAGE_BYTES);
      const pdf = data.subarray(0, 5).toString("ascii") === "%PDF-";
      if (pdf !== (entry.type === "pdf"))
        throw new Error("Archive file does not match its declared type");
      return new Response(Uint8Array.from(data), {
        headers: { "content-type": pdf ? "application/pdf" : "text/html; charset=utf-8" },
      });
    },
  };
}

export async function importContentArchive(pool: Pool, base: CrawlConfig, archive: ContentArchive) {
  const { rows } = await pool.query<{ id: string }>(
    `WITH run AS (
        INSERT INTO crawl_runs (index_version, trigger_type, triggered_by, source, source_label, source_captured_at)
        VALUES (0, 'manual', 'operator', 'archive', $1, $2) RETURNING id
      ), audit AS (
        INSERT INTO audit_log (actor, action, entity, entity_id, after)
        SELECT 'operator', 'crawl.archive.queue', 'crawl_runs', id::text,
          jsonb_build_object('label', $1::text, 'capturedAt', $2::timestamptz, 'manifestPages', $3::int) FROM run
      )
      SELECT id FROM run`,
    [archive.label, archive.capturedAt, archive.candidates.length],
  );
  const id = rows[0]!.id;
  const claimed = await runCrawlQueueOnce(pool, { ...base, archive, requestIntervalMs: 0 }, id);
  if (!claimed) {
    await pool.query(
      "UPDATE crawl_runs SET status = 'failed', finished_at = now(), error_summary = 'Another crawl holds the worker lock' WHERE id = $1 AND status = 'queued'",
      [id],
    );
  }
  const result = await pool.query<{
    id: string;
    status: string;
    pages_seen: number;
    pages_indexed: number;
    error_summary: string | null;
  }>("SELECT id, status, pages_seen, pages_indexed, error_summary FROM crawl_runs WHERE id = $1", [
    id,
  ]);
  return result.rows[0]!;
}
