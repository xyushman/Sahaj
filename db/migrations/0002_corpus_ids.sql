-- Canonical corpus identifiers.
--
-- The curated snapshot is the source of truth for citations: a chunk keeps the
-- id it has in @sahaj/corpus (for example `savings.balance`) even when it is
-- served from Postgres. Internal UUIDs are per index version so a rebuild can
-- write a fresh generation while the previous one stays queryable for rollback.

ALTER TABLE pages ADD COLUMN IF NOT EXISTS corpus_id text;
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS corpus_id text;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS corpus_id text;

CREATE UNIQUE INDEX IF NOT EXISTS pages_corpus_id_key
  ON pages (corpus_id)
  WHERE corpus_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS chunks_index_corpus_key
  ON chunks (index_version, corpus_id);

CREATE UNIQUE INDEX IF NOT EXISTS facts_index_corpus_key
  ON facts (index_version, corpus_id);

CREATE INDEX IF NOT EXISTS chunks_corpus_idx ON chunks (corpus_id);
CREATE INDEX IF NOT EXISTS facts_corpus_idx ON facts (corpus_id);
