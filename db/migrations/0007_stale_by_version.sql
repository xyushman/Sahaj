-- Standing Content Health findings are scoped to the index version that was
-- active when they were detected, so a rollback or curated reindex never
-- shows findings for content that is not being served.
ALTER TABLE stale_findings ADD COLUMN index_version integer NOT NULL DEFAULT 0;
ALTER TABLE stale_findings DROP CONSTRAINT IF EXISTS stale_findings_page_id_reason_key;
CREATE UNIQUE INDEX IF NOT EXISTS stale_findings_version_page_reason_idx
  ON stale_findings (index_version, page_id, reason);
