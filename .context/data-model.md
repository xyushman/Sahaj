# Data Model — Sahaj (PostgreSQL 16 + pgvector)

Conventions: `uuid` PKs, `timestamptz` everywhere, soft state via status enums, **append-only** for `page_versions`, `audit_log`, `messages`.

## Content domain
```sql
-- crawl control
crawl_runs(id, index_version int, trigger enum('schedule','manual','retry'), triggered_by,
           status enum('queued','running','succeeded','failed','partial','rolled_back'),
           started_at, finished_at, pages_seen, pages_changed, pages_failed, chunks_written, error_summary)
crawl_jobs(id, run_id fk, url, status enum('queued','fetching','done','failed','skipped'),
           attempts int, http_status, last_error, enqueued_at, finished_at)       -- DLQ mirrors failed rows
url_rules(id, pattern, kind enum('allow','deny'), reason, created_by, created_at)  -- admin-editable exclusions

-- pages
pages(id, canonical_url unique, title, language, content_type enum('html','pdf'), status enum('active','stale','gone','duplicate'),
      duplicate_of fk null, last_seen_at, last_changed_at, sitemap_lastmod, effective_date null, first_seen_at)
page_aliases(alias_url unique, page_id fk, redirect_chain jsonb)
page_versions(id, page_id fk, content_hash char(64), simhash bigint, s3_key, extracted_text_len,
              crawl_run_id fk, created_at)                                          -- append-only

-- retrieval units
chunks(id, page_id fk, page_version_id fk, index_version int, ord int, heading_path text, anchor text,
       text text, token_count int, tsv tsvector, embedding vector(1024), embedding_model text, lang text)
-- indexes: GIN(tsv), HNSW(embedding vector_cosine_ops), btree(index_version, page_id)
index_state(id=1, active_index_version int, previous_index_version int, updated_at, updated_by)  -- blue-green pointer

-- Fact Registry (D2)
facts(id, page_id fk, chunk_id fk, index_version int, product text, attribute text,   -- e.g. 'savings_account_x' / 'min_balance'
      value_text text, value_num numeric null, unit text null, qualifier text null,   -- e.g. 'senior_citizen','tenure>=1y'
      effective_from date null, effective_to date null, confidence real, status enum('ok','needs_review','rejected'))
conflicts(id, product, attribute, qualifier, fact_ids uuid[], detected_at, status enum('open','acknowledged','resolved','false_positive'),
          resolved_by, resolved_note)
stale_findings(id, page_id fk, reason enum('not_in_sitemap','http_4xx','old_lastmod','past_effective_date','content_conflict'),
               detected_at, status)
```

## Conversation domain
```sql
sessions(id, site_key_id fk, started_at, last_active_at, lang_pref, ip_hash, ua_hash, consent_flags jsonb)   -- no raw IP
messages(id, session_id fk, role enum('user','assistant'), content_redacted text, lang, intent text,
         answer_json jsonb null,       -- segments + citations (chunk_id@index_version)
         verdict enum('answered','cannot_find','handoff','refused','error'),
         latency_ms jsonb,             -- per stage
         tokens_in int, tokens_out int, est_cost_usd numeric(10,6), cache_hit bool, created_at)    -- append-only
feedback(id, message_id fk, rating smallint, reason enum('wrong','outdated','unclear','other'), comment_redacted, created_at)
content_gaps(id, normalized_question, lang, count int, last_seen_at, best_score real, status enum('open','planned','covered'))
```
**Privacy rule:** user text passes through the PII/credential scrubber **before** persistence; only `content_redacted` is stored. Retention: 30 days raw-redacted, aggregates kept; configurable.

## Platform domain
```sql
site_keys(id, key_hash, name, allowed_origins text[], rate_policy jsonb, config_version_id fk, status)
config_versions(id, version int, config jsonb,       -- branding, placement, languages, suggested Qs, guided journeys, feature flags
                status enum('draft','published','rolled_back'), created_by, created_at, published_at)
admin_users(id, email, name, role enum('admin','content_editor','analyst'), created_at)      -- via Cognito groups in prod
audit_log(id, actor, action, entity, entity_id, before jsonb, after jsonb, created_at)       -- append-only; written in same txn as mutation
eval_runs(id, git_sha, dataset_version, started_at, finished_at, summary jsonb)
eval_results(id, run_id fk, case_id, lang, category, scores jsonb, answer_json jsonb, latency_ms int, judge_notes text)
```

## Typed enums shared via `packages/types`
`Intent`, `Verdict`, `Lang`, `CrawlStatus`, `Role`, `ErrorCode`. **Never redefine locally.**

## Retrieval SQL sketch (hybrid + RRF)
```sql
WITH v AS (SELECT id, row_number() OVER (ORDER BY embedding <=> :qvec) r FROM chunks WHERE index_version=:iv LIMIT 40),
     t AS (SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, plainto_tsquery(:q)) DESC) r
           FROM chunks WHERE index_version=:iv AND tsv @@ plainto_tsquery(:q) LIMIT 40)
SELECT id, SUM(1.0/(60+r)) AS score FROM (SELECT * FROM v UNION ALL SELECT * FROM t) x GROUP BY id ORDER BY score DESC LIMIT 40;
```
