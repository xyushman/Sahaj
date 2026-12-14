ALTER TABLE crawl_runs
  ADD COLUMN source text NOT NULL DEFAULT 'live' CHECK (source IN ('live', 'archive')),
  ADD COLUMN source_label text,
  ADD COLUMN source_captured_at timestamptz,
  ADD CONSTRAINT archive_provenance CHECK (
    source = 'live' OR (source_label IS NOT NULL AND source_captured_at IS NOT NULL)
  );
