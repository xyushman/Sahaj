CREATE SEQUENCE index_version_sequence AS integer;
SELECT setval('index_version_sequence', GREATEST(
  COALESCE((SELECT max(index_version) FROM chunks), 0),
  COALESCE((SELECT max(index_version) FROM crawl_runs), 0),
  COALESCE((SELECT max(active_index_version) FROM index_state), 0),
  1
));

ALTER TABLE crawl_runs
  ADD COLUMN mode text NOT NULL DEFAULT 'incremental' CHECK (mode IN ('incremental', 'full')),
  ADD COLUMN requested_urls text[],
  ADD COLUMN pages_indexed integer NOT NULL DEFAULT 0,
  ADD COLUMN pages_duplicate integer NOT NULL DEFAULT 0,
  ADD COLUMN pages_unchanged integer NOT NULL DEFAULT 0;
ALTER TABLE crawl_jobs
  ADD COLUMN final_url text,
  ADD COLUMN redirect_chain text[] NOT NULL DEFAULT '{}',
  ADD COLUMN sitemap_lastmod timestamptz;

CREATE TABLE crawl_index_pages (
  index_version integer NOT NULL,
  page_id uuid NOT NULL REFERENCES pages(id),
  page_version_id uuid NOT NULL REFERENCES page_versions(id),
  title text NOT NULL,
  content_type page_content_type NOT NULL,
  language text,
  verified_at timestamptz NOT NULL DEFAULT now(),
  sitemap_lastmod timestamptz,
  linked boolean NOT NULL DEFAULT false,
  duplicate_of uuid REFERENCES pages(id),
  PRIMARY KEY (index_version, page_id)
);

CREATE TABLE crawl_findings (
  run_id uuid NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
  url text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('duplicate', 'redirect', 'not_in_sitemap', 'http_4xx', 'fetch_failed')),
  detail text,
  PRIMARY KEY (run_id, url, kind)
);
