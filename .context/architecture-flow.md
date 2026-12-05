# Architecture & Flow — Sahaj

Structured with the System Design Interview framework (Alex Xu): **understand scope → estimate → high-level design → deep dives → wrap-up/trade-offs.** Chapters leaned on: *Scale from Zero to Millions*, *Back-of-the-Envelope Estimation*, *Rate Limiter*, *Web Crawler*, *Search Autocomplete*, *Notification System*.

## 1. Scope & assumptions
- Content: ~3,000 public HTML pages + linked PDFs (fee schedules, T&Cs, disclosures). Changes: tens of pages/day.
- Users: anonymous website visitors; 3 languages (EN/HI/Hinglish), voice input.
- Admins: bank content/compliance staff (RBAC).
- Non-goals: authenticated banking data, transactions.
- Quality bar: hallucination ≤ 2%, citation accuracy ≥ 95%, p95 first-token ≤ 2 s, full answer p95 ≤ 6 s.

## 2. High-level design
```
                          ┌────────────────────────── Admin Console (React) ──┐
                          │ crawl status · conflicts · gaps · config · eval    │
                          └───────────────┬────────────────────────────────────┘
  Website ── <script> ──► Sahaj Widget    │ (JWT/RBAC)
  (Shadow-DOM component)  (chat·search·voice)
        │ HTTPS + SSE                      ▼
        ▼                         ┌────────────────┐
   CloudFront + WAF ──► ALB ────► │  API Service   │◄── Redis (rate limit, session ctx, semantic cache)
                                  │ (ECS Fargate)  │
                                  └───┬────────┬───┘
                    ┌─────────────────┘        └───────────────┐
                    ▼                                          ▼
          ┌───────────────────┐                      ┌──────────────────┐
          │ Answer Pipeline   │──── Bedrock (LLM,    │ Postgres (RDS/    │
          │ guard→intent→     │      embeddings,     │ Aurora): pages,   │
          │ retrieve→generate │      rerank)         │ chunks+pgvector,  │
          │ →verify→guard     │                      │ FTS, facts, convs │
          └───────────────────┘                      └────────▲─────────┘
                                                              │
   EventBridge (daily + on-demand) ─► SQS crawl queue ─► Crawler/Indexer Workers (ECS)
                                       └─► DLQ              fetch → extract → dedupe → chunk → embed → facts → conflict-check → publish
                                                          S3: raw HTML/PDF snapshots
   CloudWatch · OpenTelemetry · X-Ray · Cost dashboards ◄── everything
```

## 3. Capacity estimation (assumptions, adjustable)
| Item | Assumption | Result |
|------|-----------|--------|
| Chat sessions/day | 100k | |
| Turns/session | 4 | 400k turns/day |
| Average QPS | 400k / 86,400 | ≈ 4.6 |
| Peak QPS (10× spike, campaign) | | ≈ 50 QPS, ~500 concurrent SSE streams |
| Tokens/turn | ~3,000 in (context) + ~300 out | ~1.2B in / 120M out per day (use caching + small models for non-generation steps) |
| Chunks | 3,000 pages × ~10 | ~30k chunks |
| Vector storage | 30k × 1024-d float32 ≈ 4 KB | ~120 MB (trivial → pgvector is enough; OpenSearch is the scale-up path) |
| Raw snapshots | ~3,000 × 200 KB | ~600 MB in S3/day-versioned |
| Semantic cache hit-rate target | FAQ-heavy traffic | 30–40% → cuts LLM cost proportionally |

**Takeaway:** the bottleneck is LLM throughput and cost, not storage. Design levers: model tiering, response cache, retrieval-first short-circuit, streaming, per-IP/session rate limits.

## 4. Deep dive — Content pipeline (Task 1) *(Web Crawler chapter)*
1. **Seed & frontier:** parse `sitemap.xml` (+ nested sitemap indexes). URL frontier = SQS queue with priority (changed `lastmod` first). Allow-list/deny-list rules in DB (admin-editable). `robots.txt` respected.
2. **Politeness:** per-host token bucket (default 2 req/s, configurable), exponential back-off, conditional GET (`ETag`/`If-Modified-Since`), timeouts, retries → DLQ.
3. **Redirects & canonicals:** follow ≤ 5 hops, store chain, index only the **canonical URL**; alias table maps all variants → canonical.
4. **Extraction:** boilerplate removal (nav/footer), main-content text, heading tree, tables → row-aware markdown, PDF → text/tables (pdfplumber), page title, breadcrumbs, `lastmod`, detected "effective from" dates.
5. **Duplicate detection:** exact (SHA-256 of normalised text) + near-duplicate (SimHash, Hamming ≤ 3) → cluster; keep canonical, flag others as `duplicate_of`.
6. **Chunking:** structure-aware (by heading), 300–500 tokens, 50 overlap, each chunk prefixed with breadcrumb (`Savings › Account X › Fees`). Tables kept intact or chunked per row-group with header repeated.
7. **Embedding:** multilingual embedding model on Bedrock (Cohere Embed Multilingual or Titan Text Embeddings V2 — pick by Hinglish eval in Day 11). Store `embedding_model` + version on each chunk.
8. **Fact extraction (D2):** LLM structured-output pass over chunks tagged as rate/fee/eligibility/documents → `facts` rows with source chunk + char offsets. Low confidence → `needs_review`.
9. **Conflict & stale detection (D3):** same `(product, attribute)` with different values across canonical pages → `conflicts` row; pages not in sitemap / HTTP 404 / `lastmod` older than threshold / containing past "effective until" dates → `stale`.
10. **Blue-green publish:** each crawl run builds into `index_version = N+1`; after sanity checks (page count delta, chunk count, smoke queries) the `active_index` pointer flips atomically. **Rollback = flip pointer back** (satisfies "rollback").
11. **Schedule:** EventBridge daily 02:00 IST + `POST /v1/admin/crawl/runs` on demand. Incremental by default (only changed hashes re-embedded) → cheap + fast.

## 5. Deep dive — Answer pipeline (Task 2)
```
user msg
 1. INPUT GUARD   PII/credential scrub (OTP, PIN, CVV, card, Aadhaar, PAN, a/c no.), injection heuristics + classifier, length/abuse limits
 2. LANG + NORMALISE   detect {en, hi, hinglish}; fix typos; transliterate Roman Hindi; keep original for echo
 3. CONTEXTUALISE   rewrite follow-up into standalone query using last N turns (coreference: "and for senior citizens?")
 4. INTENT ROUTER  INFO | COMPARE | ELIGIBILITY | JOURNEY | SECURE_ACTION | HUMAN_HELP | ADVICE | OUT_OF_SCOPE | ABUSE
        └─ SECURE_ACTION / HUMAN_HELP / ADVICE / ABUSE → templated safe response + official link (skip steps 5-8)
 5. RETRIEVE   hybrid: BM25 (Postgres FTS) + vector (pgvector) → RRF fusion (top 40) → reranker (top 8)
               multi-page: query decomposition (≤3 sub-queries) → union → dedupe → diversity by page
               fact lookup: if query asks a number/eligibility, pull matching Fact Registry rows
        └─ top score < τ or no supporting evidence → "cannot reliably find" path + nearest official pages + contact page
 5b. SEMANTIC CACHE   (before 5) normalised-query embedding vs cache (same index_version, same language) → hit returns stored cited answer
 6. GENERATE   LLM (Bedrock) with strict system prompt + chunks + facts; **structured output**:
               { segments:[{text, claim_ids, citations:[chunk_id]}], follow_ups:[…], confidence, handoff }
 7. VERIFY (D1/D2)   per-segment entailment check vs cited chunks (small model); number/date/unit regex must appear in cited text or facts;
               failed segment → regenerate once → else drop; if < 50% of segments survive → "cannot reliably find"
 8. OUTPUT GUARD   no advice/commitment phrases ("guaranteed", "you should invest"), no system-prompt leakage, no PII echo, disclaimer where needed
 9. TRANSLATE/RENDER   answer in user language & script; attach receipts (title, URL#anchor, last_verified); suggested follow-ups
10. LOG   trace (no raw PII), latency per stage, tokens, cost, verdicts → analytics + Content Gap pipeline
```
**Model tiering (cost control):** small/fast model for steps 1-4 & 7; stronger model only for step 6. Reranker is a cross-encoder/Bedrock rerank, not an LLM.

**"Can't find" behaviour:** explicit sentence + closest official pages + support channel. Counts toward refusal accuracy in the benchmark; also logged to Content Gap report.

## 6. Voice (Task 3)
- Input: browser Web Speech API (`en-IN`, `hi-IN`) as default (zero server cost). Fallback: Amazon Transcribe streaming via WebSocket for unsupported browsers.
- Transcript is shown and editable before send (avoids mis-hearing numbers).
- Optional output: Amazon Polly (Hindi/Indian English voice) or `speechSynthesis`; toggle in widget.

## 7. Rate limiting & resilience *(Rate Limiter chapter)*
- **Token bucket** in Redis: per-IP (30/min), per-session (15/min), per-site-key (global budget), admin API separately. Return `429` + `Retry-After`.
- Timeouts per stage (retrieve 800 ms, LLM 12 s), retries with jitter (max 2), circuit breaker on Bedrock → fallback to **search-only mode** (retrieval results with snippets, no generation). Graceful degradation = still useful.
- Backpressure: SSE connection cap per task; autoscale on CPU + active connections + queue depth.
- Idempotent crawl jobs; DLQ + alarms.

## 8. Suggested questions & autocomplete *(Search Autocomplete chapter)*
- Seeded from top FAQs + Content Gap analytics; stored per language.
- Prefix match via Redis sorted set / trie in memory (refreshed on index publish); debounced 150 ms in widget.

## 9. Caching layers
CDN (widget JS, config) → Redis semantic/response cache (keyed by `index_version`) → embedding cache → HTTP cache for crawl (ETag).

## 10. Data consistency
- Content store is **append-only versions** (`page_versions`); answers cite `chunk_id@index_version` so a receipt stays reproducible even after content changes.
- Cache invalidates on `index_version` change.

## 11. Decision log (Chosen / Alternative / Why)
| Decision | Chosen | Alternative | Why |
|----------|--------|-------------|-----|
| Vector+text store | Postgres + pgvector + FTS | OpenSearch Serverless | 30k chunks fits easily; one DB to operate; hybrid search in SQL. OpenSearch is the documented scale-out path |
| Queue | SQS + DLQ | Kafka | Managed, simple, enough throughput |
| Compute | ECS Fargate | Lambda / EKS | Long SSE streams + workers; less ops than EKS |
| LLM | Bedrock (Claude family) | OpenAI API | Stays inside AWS sandbox controls, IAM, no key sprawl; keep OpenAI as eval cross-check/judge |
| Streaming | SSE | WebSocket | One-way token stream, proxies/CDN friendly, auto-reconnect |
| Chunking | Structure-aware | Fixed window | Preserves tables/headings → better citations |
| Verification | Claim-level entailment + numeric check | Prompt-only grounding | Measurable, enforceable |
| Multi-tenant keys | Site key + origin allow-list | Full auth | Public widget; abuse controlled by WAF + rate limit |
| Rollback | Pointer flip on index/config versions | Re-crawl | Instant, safe |

## 12. Bottlenecks & future scale
LLM quota/latency → cache + tiering + request queue; reranker latency → limit candidates; Postgres vector → read replicas, then OpenSearch; multi-region active-passive for DR (Route 53 failover); per-tenant isolation if AU adds more sites/apps.
