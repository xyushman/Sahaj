-- Sahaj initial schema — mirrors .context/data-model.md
-- Append-only tables: page_versions, audit_log, messages.
-- Idempotency/versioning is handled by scripts/migrate.mjs (schema_migrations).

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Enums ─────────────────────────────────────────────────────────────────
CREATE TYPE crawl_trigger AS ENUM ('schedule', 'manual', 'retry');
CREATE TYPE crawl_status AS ENUM ('queued', 'running', 'succeeded', 'failed', 'partial', 'rolled_back');
CREATE TYPE crawl_job_status AS ENUM ('queued', 'fetching', 'done', 'failed', 'skipped');
CREATE TYPE url_rule_kind AS ENUM ('allow', 'deny');
CREATE TYPE page_content_type AS ENUM ('html', 'pdf');
CREATE TYPE page_status AS ENUM ('active', 'stale', 'gone', 'duplicate');
CREATE TYPE fact_status AS ENUM ('ok', 'needs_review', 'rejected');
CREATE TYPE conflict_status AS ENUM ('open', 'acknowledged', 'resolved', 'false_positive');
CREATE TYPE stale_reason AS ENUM ('not_in_sitemap', 'http_4xx', 'old_lastmod', 'past_effective_date', 'content_conflict');
CREATE TYPE message_role AS ENUM ('user', 'assistant');
CREATE TYPE verdict AS ENUM ('answered', 'cannot_find', 'handoff', 'refused', 'error');
CREATE TYPE feedback_reason AS ENUM ('wrong', 'outdated', 'unclear', 'other');
CREATE TYPE content_gap_status AS ENUM ('open', 'planned', 'covered');
CREATE TYPE config_status AS ENUM ('draft', 'published', 'rolled_back');
CREATE TYPE admin_role AS ENUM ('admin', 'content_editor', 'analyst');

-- ── Platform ──────────────────────────────────────────────────────────────
CREATE TABLE admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  role admin_role NOT NULL DEFAULT 'analyst',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE config_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version integer NOT NULL UNIQUE,
  config jsonb NOT NULL,
  status config_status NOT NULL DEFAULT 'draft',
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE TABLE site_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash text NOT NULL UNIQUE,
  name text NOT NULL,
  allowed_origins text[] NOT NULL DEFAULT '{}',
  rate_policy jsonb NOT NULL DEFAULT '{}'::jsonb,
  config_version_id uuid REFERENCES config_versions(id),
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ── Crawl control ─────────────────────────────────────────────────────────
CREATE TABLE crawl_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  index_version integer NOT NULL,
  trigger_type crawl_trigger NOT NULL,
  triggered_by text,
  status crawl_status NOT NULL DEFAULT 'queued',
  started_at timestamptz,
  finished_at timestamptz,
  pages_seen integer NOT NULL DEFAULT 0,
  pages_changed integer NOT NULL DEFAULT 0,
  pages_failed integer NOT NULL DEFAULT 0,
  chunks_written integer NOT NULL DEFAULT 0,
  error_summary text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crawl_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
  url text NOT NULL,
  status crawl_job_status NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  http_status integer,
  last_error text,
  enqueued_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX crawl_jobs_run_status_idx ON crawl_jobs (run_id, status);

CREATE TABLE url_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pattern text NOT NULL,
  kind url_rule_kind NOT NULL,
  reason text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ── Pages & versions ──────────────────────────────────────────────────────
CREATE TABLE pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_url text NOT NULL UNIQUE,
  title text NOT NULL,
  language text,
  content_type page_content_type NOT NULL DEFAULT 'html',
  status page_status NOT NULL DEFAULT 'active',
  duplicate_of uuid REFERENCES pages(id),
  last_seen_at timestamptz,
  last_changed_at timestamptz,
  sitemap_lastmod timestamptz,
  effective_date date,
  first_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pages_status_idx ON pages (status);

CREATE TABLE page_aliases (
  alias_url text PRIMARY KEY,
  page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  redirect_chain jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE page_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  content_hash char(64) NOT NULL,
  simhash bigint,
  s3_key text,
  extracted_text_len integer,
  crawl_run_id uuid REFERENCES crawl_runs(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (page_id, content_hash)
);
CREATE INDEX page_versions_page_idx ON page_versions (page_id, created_at DESC);

-- ── Retrieval units ───────────────────────────────────────────────────────
CREATE TABLE chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  page_version_id uuid NOT NULL REFERENCES page_versions(id) ON DELETE CASCADE,
  index_version integer NOT NULL,
  ord integer NOT NULL,
  heading_path text,
  anchor text,
  text text NOT NULL,
  token_count integer,
  tsv tsvector,
  embedding vector(1024),
  embedding_model text,
  lang text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chunks_tsv_idx ON chunks USING GIN (tsv);
CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX chunks_index_page_idx ON chunks (index_version, page_id);
CREATE INDEX chunks_index_lang_idx ON chunks (index_version, lang);

CREATE TABLE index_state (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  active_index_version integer NOT NULL DEFAULT 0,
  previous_index_version integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

-- ── Fact registry & content health ────────────────────────────────────────
CREATE TABLE facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  chunk_id uuid NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
  index_version integer NOT NULL,
  product text NOT NULL,
  attribute text NOT NULL,
  value_text text NOT NULL,
  value_num numeric,
  unit text,
  qualifier text,
  effective_from date,
  effective_to date,
  confidence real NOT NULL DEFAULT 0.5,
  status fact_status NOT NULL DEFAULT 'ok',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX facts_product_attr_idx ON facts (product, attribute);
CREATE INDEX facts_status_idx ON facts (status);

CREATE TABLE conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product text NOT NULL,
  attribute text NOT NULL,
  qualifier text,
  fact_ids uuid[] NOT NULL DEFAULT '{}',
  detected_at timestamptz NOT NULL DEFAULT now(),
  status conflict_status NOT NULL DEFAULT 'open',
  resolved_by text,
  resolved_note text
);

CREATE TABLE stale_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  reason stale_reason NOT NULL,
  detected_at timestamptz NOT NULL DEFAULT now(),
  status content_gap_status NOT NULL DEFAULT 'open'
);

-- ── Conversation ──────────────────────────────────────────────────────────
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_key_id uuid REFERENCES site_keys(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz NOT NULL DEFAULT now(),
  lang_pref text,
  ip_hash text,
  ua_hash text,
  consent_flags jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  role message_role NOT NULL,
  content_redacted text NOT NULL,
  lang text,
  intent text,
  answer_json jsonb,
  verdict verdict,
  latency_ms jsonb,
  tokens_in integer,
  tokens_out integer,
  est_cost_usd numeric(10, 6),
  cache_hit boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_session_idx ON messages (session_id, created_at);

CREATE TABLE feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating IN (-1, 1)),
  reason feedback_reason,
  comment_redacted text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE content_gaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  normalized_question text NOT NULL,
  lang text,
  count integer NOT NULL DEFAULT 1,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  best_score real,
  status content_gap_status NOT NULL DEFAULT 'open'
);

-- ── Audit & eval ──────────────────────────────────────────────────────────
CREATE TABLE audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id);

CREATE TABLE eval_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  git_sha text NOT NULL,
  dataset_version text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  summary jsonb
);

CREATE TABLE eval_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
  case_id text NOT NULL,
  lang text,
  category text,
  scores jsonb,
  answer_json jsonb,
  latency_ms integer,
  judge_notes text
);

INSERT INTO index_state (id, active_index_version, previous_index_version, updated_by)
VALUES (1, 1, NULL, 'migration')
ON CONFLICT (id) DO NOTHING;
