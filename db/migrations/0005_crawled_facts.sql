ALTER TABLE facts
  ADD COLUMN evidence_text text,
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN reviewed_by text,
  ADD COLUMN review_note text,
  ADD CONSTRAINT fact_date_order CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from);

ALTER TABLE conflicts ADD COLUMN index_version integer;

CREATE INDEX facts_review_queue_idx ON facts (index_version, status, product, attribute) WHERE evidence_text IS NOT NULL;
CREATE INDEX facts_review_passage_idx ON facts (chunk_id) WHERE evidence_text IS NOT NULL;
CREATE INDEX chunks_fact_scan_idx ON chunks (index_version, id);
CREATE INDEX conflicts_version_status_idx ON conflicts (index_version, status);
CREATE INDEX conflicts_fact_ids_idx ON conflicts USING gin (fact_ids);

ALTER TABLE index_state ADD COLUMN fact_review_revision integer NOT NULL DEFAULT 0;
