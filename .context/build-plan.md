# Build Plan — Sahaj (Repo Execution Backlog)

> **Status:** Planning artifact only. No application code written yet.
> **Source of truth:** `.context/architecture-flow.md`, `api-contract.md`, `data-model.md`, `implementation-plan.md`. This file adds the *repo-specific execution order, handoffs, budgets and cut line*. On any conflict, the four files above win until this file is amended.
> **Today:** Sat 05 Dec 2026 · Idea phase closes **09 Dec, 23:59 IST** · Prototype **10–20 Dec** · Finale ~**28 Dec, Jaipur**.

---

## 0. Operating model & assumptions

| Item | Assumption | Consequence if wrong |
|------|-----------|----------------------|
| Team | **1 human integrator + AI agents** (Planning / Execution / Security / Eval). The 4-person split in `implementation-plan.md` maps to agent roles B→A→C(min)→D(min). | If a real 2–4 person team appears, re-parallelise per the original phase table; this plan still holds as the dependency order. |
| Time | Prototype = **11 working days** (Dec 10–20), ~6 focused hours/day of human+agent throughput. | Drop from the cut line bottom-up (§6), never from the trust core. |
| Toolchain (verified) | Node **22.14.0**, npm 11.11.1, Docker **29.10.1**, git 2.48.1 present. **pnpm missing** → enable via `corepack enable pnpm`. **No AWS/OpenAI env vars present.** | Blocked on pnpm → `corepack prepare pnpm@9 --activate`. Blocked on creds → mock adapter is already the default. |
| Host | Windows 11; repo at `D:\Side Work\Project\Au-Project` (not yet a git repo). | Commit LF normalisation (`.gitattributes`) to avoid CRLF in SQL/migrations. |
| Stack | TypeScript monorepo (pnpm + Turborepo), Fastify API, Postgres 16 + pgvector, Redis 7, React admin, Lit Shadow-DOM widget, AWS Bedrock in staging/prod. | Documented in `architecture-flow.md §11`; not re-litigated here. |
| Authorised content | AU Bank public site + sitemap only; robots/exclusions respected. | Fallback snapshots; never crawl non-approved URLs. |

**Planning-agent rules applied:** P1 plan before code · P2 contract-first handoffs · P3 numbers, not adjectives · P4 dependency sequence · P5 one decision, one trade-off row.
**Non-negotiables carried from `agent-rules.md`:** no answer without receipts · numbers from Fact Registry + numeric check · enums/schemas only from `packages/types` · PII scrubbed before storage/LLM · fail loud/safe · vertical slice first · Sahaj-Bench must not regress > 2 pts.

---

## 1. Definition of success (demo gate)

A build is **demo-ready** only when all of the following are true on staging:

1. Widget embeds on a mock AU page with a single `<script>` tag, Shadow DOM, no global CSS leakage, loader < 20 KB gz.
2. EN + Hinglish question → streamed answer → **every segment has a clickable receipt** (`title`, `URL#anchor`, `last verified`).
3. Multi-turn follow-up keeps context ("and for senior citizens?").
4. A genuinely unanswerable question returns `cannot_find` with nearest official pages + support link — not a guess.
5. An injection attempt is refused and logged; retrieved content is treated as data.
6. "Block my card" routes to `SECURE_ACTION` handoff; no generation, no transaction/tool access.
7. Rates/fees in answers match cited text/facts (numeric fidelity 100% on the bench sample).
8. `POST /v1/admin/crawl/runs` triggers an incremental crawl; admin sees status/failures; **index rollback flips the pointer in < 1 min**.
9. Published `Sahaj-Bench` report exists (≥ 60 cases at demo, ≥ 300 by submission) with per-language tables + latency.
10. k6 evidence: 500 concurrent SSE / 10× spike, error rate < 1%, p95 TTFT ≤ 2 s, full answer ≤ 6 s (or documented fallback behaviour).

**Definition of Done per row** (from `implementation-plan.md`): matches `api-contract.md` · Zod-validated at edge · role/rate-guarded · audit-logged for admin mutations · unit + contract test · metrics emitted · no PII in logs · README updated · bench not regressed.

---

## 2. Prototype architecture (local-first, AWS-compatible)

```
                        ┌────────────── apps/admin (React, Phase 3) ──────────────┐
                        │ crawl · conflicts · gaps · config · eval · audit        │
                        └───────────────────────┬────────────────────────────────┘
                                                │ JWT (mocked locally → Cognito later)
 Browser mock host page                         ▼
   └─ <script src=sahaj.js> ──► packages/widget (Lit + Shadow DOM)
            │  POST /v1/sessions, POST /v1/chat (SSE via fetch stream)
            ▼
     apps/api (Fastify + Zod) ──► Postgres 16 + pgvector (pages, chunks, facts, messages, audit)
            │        │            Redis 7 (rate limit, session ctx, semantic cache)
            │        └───────────► packages/ai adapter ──► mock (default) | Bedrock (staging/prod)
            │        └───────────► packages/guard (PII scrub, injection score, output guard)
            ▼
     apps/worker (crawl/index jobs) ──► queue adapter (local Postgres job table | SQS+DLQ in AWS)
            │
            └─► S3 raw snapshots (local: ./var/snapshots)

 Shared: packages/types (Zod schemas + enums + OpenAPI), packages/eval (Sahaj-Bench), db/migrations (SQL)
```

**Key architectural constraint for the prototype:** the API and worker must run with **zero cloud credentials** by default. Every cloud dependency (LLM, embeddings, rerank, queue, object store) sits behind an adapter selected by env (`AI_PROVIDER=mock|bedrock`, `QUEUE_DRIVER=pg|sqs`, `STORAGE_DRIVER=fs|s3`). Same code path, same contract tests in both modes.

---

## 3. Target repo layout

```
Au-Project/
├─ .context/                 # source of truth (this folder)
├─ apps/
│  ├─ api/                   # Fastify HTTP + SSE, auth, rate limit, OpenAPI
│  ├─ worker/                # crawl → extract → dedupe → chunk → embed → facts → publish
│  └─ admin/                 # React admin console (Phase 3; stub page in Phase 1)
├─ packages/
│  ├─ types/                 # Zod schemas, enums, SSE events, OpenAPI generation
│  ├─ guard/                 # pure PII/credential scrub + injection + output checks
│  ├─ ai/                    # LlmProvider, EmbeddingProvider, RerankProvider (mock | bedrock)
│  ├─ widget/                # Lit web component, SSE client, styles (Shadow DOM)
│  └─ eval/                  # Sahaj-Bench runner, judge, reports, thresholds
├─ db/
│  ├─ migrations/            # plain SQL, LF, append-only tables preserved
│  └─ seed/                  # demo pages, seeded conflicts, site key, config
├─ infra/                    # CDK/Terraform (Phase 4 minimum; compose first)
├─ scripts/                  # load test (k6), demo reset, snapshot import
├─ docker-compose.yml        # pgvector/pgvector:pg16 + redis:7
└─ .context/
```

**Why `packages/ai` / `packages/guard` exist:** both API and worker need them; duplicating adapters is how FE/BE and index/query drift happens. `packages/types` remains the only contract home — no enums elsewhere.

---

## 4. Contract-first handoff ledger

`H0` = **10 Dec, 09:00 IST**. Every producer ships a mock/fallback so the consumer never blocks. A handoff is "deliverable" only when the Zod schema exists in `packages/types` and the consumer can run against mock data.

| ID | Artifact (contract source) | Producer → Consumer | Mock / fallback | Due |
|----|----------------------------|---------------------|-----------------|-----|
| H1 | `packages/types` v0: `Lang`, `Intent`, `Verdict`, `Role`, `CrawlStatus`, `ErrorCode` + `Session`, `ChatRequest`, SSE events, `Citation`, `WidgetConfig`, error shape | Exec-B → A/D | Hand-written fixtures in `packages/types/fixtures` | H0 + 4 h |
| H2 | Generated OpenAPI 3.1 + mock server (MSW/Prism) + Storybook stub data | Exec-B → A | `pnpm mock:api` serves H1 fixtures | H0 + 8 h |
| H3 | `docker-compose.yml` (pgvector + redis), `.env.example`, migration runner, seed site key | Exec-C → all | Compose up = working DB in one command | H0 + 2 h |
| H4 | Crawler MVP → `index_version=1` for ~100-page subset (pages, chunks, embeddings) | Exec-C → Exec-B | Seed SQL with 20 hand-curated chunks | H0 + 18 h |
| H5 | `GET /v1/search` + `POST /v1/sessions` against real data | Exec-B → Exec-A | Mock server responses | H0 + 24 h |
| H6 | `POST /v1/chat` SSE stub (meta/status/token/segment/citations/followups/done, error) | Exec-B → Exec-A | Deterministic scripted stream | H0 + 6 h |
| H7 | Answer pipeline v1: retrieve → generate (mock) → segment citations → verdict | Exec-B → Exec-D | `?stream=false` JSON fixture | H0 + 48 h |
| H8 | `packages/guard` API: `scrubInput`, `injectionScore`, `checkOutput`, link allow-list | Exec-D → Exec-B | Rule-table unit fixtures | H0 + 54 h (Phase 2 start) |
| H9 | Fact Registry extraction + conflict/stale detection on curated pages | Exec-C → Exec-B/A | 3 products with hand-verified facts | H0 + 96 h |
| H10 | Sahaj-Bench harness + 60 cases + judge prompt + report JSON | Exec-D → all | 10-case smoke dataset in CI | H0 + 48 h |
| H11 | Admin read APIs: crawl runs/jobs, pages, conflicts, gaps + audit write | Exec-B → Exec-D | OpenAPI mock | H0 + 132 h |
| H12 | Index + config version endpoints incl. rollback | Exec-B → Exec-D | Mock pointer flip | H0 + 132 h |
| H13 | k6 scripts (ramp 10→500, spike, soak) + result template | Exec-C → Exec-D | 20-VU smoke run | H0 + 156 h |

**Rule:** if a handoff slips, the consumer continues on the mock and the slippage is logged in standup — no blocking, no contract drift.

---

## 5. Phased backlog (dependency-ordered)

### Phase 0 — Idea phase (Dec 5–9) · plan + proof of feasibility, no product code
| Day | Deliverable | Owner | Acceptance |
|-----|-------------|-------|------------|
| Dec 5 | `.context/` locked; repo git init; pnpm via corepack; compose skeleton decided | Human/Planning | `git status` clean, context committed; **no app code** |
| Dec 6 | Sitemap spike: fetch `sitemap.xml`, count URLs, sample 20 HTML + 5 PDFs, robots/exclusion notes, embedding candidates | Exec-C/B | Written spike note with counts, 5 sample chunkings, 3 embedding candidates |
| Dec 7 | Architecture diagram + widget/admin mock + Fact Registry on 3 real products | Planning/A | 3 products × ≥ 4 attributes with source anchors |
| Dec 8 | Idea deck v1 (10 slides per `idea-and-differentiators.md`) + dry-run pitch | Human | Deck covers D1–D8, security limitations, eval plan, cost |
| Dec 9 | Submit idea phase; ask organisers for sandbox + "Inputs" access | Human | Submission confirmed |

**Gate:** do not start Phase 1 until the sitemap spike confirms crawl feasibility or a snapshot fallback is agreed.

### Phase 1 — Thin vertical slice (Dec 10–12)
Order: **H3 → H1 → H6/H5 → H4 → H7 → H10**.
- Workspace scaffold (pnpm/Turborepo, tsconfig, lint, Vitest), `packages/types` v0, OpenAPI generation.
- API: `POST /v1/sessions`, `POST /v1/chat` (SSE stub then mocked pipeline), `GET /v1/health`, `GET /v1/widget/config`, error shape + requestId.
- Crawler MVP: 100-page subset → extract → chunk → **deterministic local embeddings** (mock) → `index_version=1`.
- Retrieval v1: Postgres FTS + pgvector + RRF (rerank optional behind flag).
- Widget shell: launcher, panel, SSE client (POST + `ReadableStream`, **not** `EventSource`), answer card with receipts against mock then real API.
- Benchmark harness skeleton + first 60 questions.

**Exit criteria:** 10 sample questions answered end-to-end on staging/local with working citation links; `pnpm dev` + `docker compose up` are the only setup steps.

### Phase 2 — Trust core (Dec 13–15)
- `packages/guard` v1 (PII/credential scrub incl. Luhn/Verhoeff, injection heuristics, output phrase/link guard) + tests per input path.
- Intent router + templated handoff for `SECURE_ACTION | HUMAN_HELP | ADVICE | ABUSE | OUT_OF_SCOPE`.
- Verifier: per-segment entailment + numeric/date check; one regeneration → drop → `cannot_find` if < 50% survive.
- Fact Registry extraction + conflict/stale detection; seed 10 synthetic conflicts in a test mirror.
- Hinglish normaliser + language ID + embedding bake-off (recall on Hinglish queries).
- Follow-up contextualiser (last N turns) with per-session isolation.
- Voice input (Web Speech API) + editable transcript.
- Full ~3,000-page crawl + PDFs; dedupe/redirect handling; daily schedule; blue-green publish.

**Exit:** Sahaj-Bench v1 ≥ 200 cases run; baseline metrics recorded; ablation switches (`no-verifier`, `vector-only`, `no-hybrid`, `no-normalise`) exist.

### Phase 3 — Product surface & admin (Dec 16–17)
- Suggested questions + autocomplete; guided journeys (Find my account, Compare); comparison table from facts; "Explain simply"; a11y pass.
- Admin console: Dashboard, Crawl, Content Health, Gaps, Config draft/publish/rollback, Keys & Origins, Eval, Audit.
- Rate limiter (Redis token bucket: per-IP 30/min, per-session 15/min, per-site-key budget), circuit breaker → **search-only fallback**, semantic cache keyed by `index_version`.
- Embed packaging: `sahaj.js` snippet + `@sahaj/widget`; demo host page mimicking AU.
- OpenAPI docs at `/v1/docs`; audit log written in the same transaction as admin mutations.

**Exit:** full demo script (§7) runnable without developer intervention.

### Phase 4 — Hardening & proof (Dec 18–19)
- Full bench ≥ 360 cases + human double-score (60 stratified, Cohen's κ) + ablations + CI gate (> 2 pt drop fails).
- Red-team suite ≥ 80; report ASR honestly; fix top breaks.
- k6 load/spike/soak; fault injection (kill task mid-stream, throttle Bedrock → circuit → search-only); one real restore drill.
- Dashboards/alarms; cost-per-interaction table at 10k/100k/1M interactions.
- Lighthouse before/after embed; a11y audit (NVDA/TalkBack).

**Exit:** README + benchmark report + limitations doc ready for submission.

### Phase 5 — Submission & finale (Dec 20–28)
- Dec 20 AM: feature freeze, tag release, 3-min demo video backup.
- Dec 20 PM: benchmark-first deck, submit before 23:59.
- Finale prep: hidden-question hardening, offline fallback demo, rehearse security/cost/scale Q&A.

---

## 5.5 Two-track work split (2 owners or 2 agent tracks)

> Detailed phase-by-phase version: **`two-person-plan.md`** (2 parallel tracks, 6 gates, ownership + cut ladder). This section is the summary.

**Split principle:** divide by **interface, not by layer**. One track owns the *answer truth path* (content → retrieval → generation → verification → API). The other owns everything the *user, admin and judge touch*, plus *proof* (widget, admin UI, guards, eval, load, security). The only meeting points are `packages/types`, the OpenAPI spec, and the DB schema. Every consumer starts against mocks on Day 1.

### Ownership map

| | **Track 1 — Trust Core** (roles B+C) | **Track 2 — Experience & Assurance** (roles A+D) |
|---|---|---|
| Mission | Make answers correct, cited and safe to serve | Make it usable, demoable and provable |
| Owns dirs | `apps/api/**`, `apps/worker/**`, `packages/types/**`, `packages/ai/**`, `db/**`, `infra/**` | `packages/widget/**`, `apps/admin/**`, `packages/guard/**`, `packages/eval/**`, `apps/demo-host/**`, `scripts/k6/**` |
| Core deliverables | types + OpenAPI, crawl/index, hybrid retrieval, generation, verifier, Fact Registry, conflicts/stale, intent router, admin APIs, rate limit/cache, rollback, audit | widget (Shadow DOM, SSE client, voice, a11y), admin console, guard package (PII/injection/output), Sahaj-Bench, red-team, k6 evidence, embed packaging, demo host, report |
| Handoffs produced | H1–H7, H9, H11, H12 | H8, H10, H13 (+ consumes H1–H7) |
| Critical path? | **Yes** — if this slips, there is no product | No for the slice (mocked), **yes for submission** (proof/surfaces) |
| Best-fit person | Strong backend/ML/Postgres | Strong full-stack/product + evaluation discipline |

**Contract rule:** Track 1 authors `packages/types` and the OpenAPI spec; Track 2 reviews and consumes. Any schema change = one PR, both approve, fixtures updated in the same PR. `packages/guard` is *implemented* by Track 2 (security independence) and *integrated* by Track 1 inside the answer pipeline.

### Parallel day-by-day plan

| Date | Track 1 — Trust Core | Track 2 — Experience & Assurance | Integration |
|------|----------------------|----------------------------------|-------------|
| Dec 10 | H3 compose + migrations · H1 types v0 + OpenAPI · API health/sessions/chat SSE stub (H6) | Mock fixtures + Storybook · widget shell (launcher/panel) · guard spec + PII/credential test table · 40-question dataset skeleton | H1 mock live |
| Dec 11 | H4 100-page index v1 · H5 `/v1/search` real · retrieval v1 (FTS + pgvector + RRF) | SSE client + answer card + receipts + all states · voice input · bench runner skeleton | widget → mock server |
| **Dec 12** | H7 answer pipeline v1 (mock LLM) with segment citations + verdict · verifier scaffold | Widget against **real** API · 60-case bench + first baseline · guard v1 (scrub + injection score) | **Checkpoint 1: 10 cited answers E2E** |
| Dec 13–14 | Verifier + numeric/date check + `cannot_find` · intent router + handoffs · Fact Registry extraction start | Guard v1 complete (output/link guard) · red-team suite start · admin shell (crawl dashboard) · a11y foundations | guard integrated |
| **Dec 15** | Full ~3,000-page crawl + conflicts/stale · Hinglish normaliser + embedding bake-off · multi-turn contextualiser | Admin pages (crawl, conflicts, gaps, config) · journeys/comparison UI · bench ≥ 200 cases | **Checkpoint 2: trusted answers + bench v1** |
| Dec 16–17 | H11/H12 admin APIs + audit · rate limiter + search-only fallback · semantic cache · OpenAPI docs | Suggestions/autocomplete · comparison view · embed packaging (script + npm) + demo host · admin wired to real APIs | demo script beats 1–4 |
| Dec 18–19 | Load/fault-injection hooks · autoscaling · top-10 failure fixes · tuning | Full bench ≥ 360 + human eval + ablations · red-team final · k6 · Lighthouse/a11y · cost table + report | demo beats 5–9 |
| Dec 20 | Freeze server, tag release, support dry-run | Final deck, demo video backup, README/limitations | joint submission |

### Why not the obvious alternatives
| Split | Problem |
|-------|---------|
| FE vs BE only | Track 2 idles until the API exists; eval/security/load have no owner; integration bugs surface late. |
| Build first, then test | No parallelism; benchmark/red-team become a last-day scramble; no time to fix what they find. |
| Split by feature (savings vs FD) | Duplicates crawler/retrieval/verifier and creates two drifting contracts. |
| Split by phase (correctness then demo) | Correct — as a *fallback* sequencing (below), but wasteful when two people can run in parallel. |

### If "2 parts" means two sequential phases instead of two people
- **Part 1 — Dec 10–15 "Make it correct":** types/API → crawl/index → retrieval → generation → verifier → guards → intent/facts. Exit: bench v1 with baseline.
- **Part 2 — Dec 16–20 "Make it demoable and provable":** widget → admin → journeys → embed → ops/load → bench 360 → red-team → report/submission.
This is the solo fallback: same order, no parallel mocks, cut line enforced harder.

## 6. MVP cut line (protect the demo)

**Must ship (demo fails without it):**
1. Grounded EN + Hinglish answers with per-segment receipts.
2. Honest `cannot_find` + nearest pages.
3. Secure-intent handoff (no generation).
4. Visible injection resistance.
5. Search-only degraded mode when LLM is down.
6. Script-tag embed with Shadow DOM.
7. Admin crawl trigger + status + **index rollback**.
8. Bench ≥ 60 cases + one load-test chart + cost estimate.
9. Fact registry for at least fees/rates/min-balance on the demo products.
10. Verifier + numeric check on the answer path.

**Should ship (ranked):** HI parity → voice input → fact chips/comparison → guided journeys → semantic cache → admin conflicts/gaps → autocomplete.
**Explicitly cut from prototype:** voice output, OpenSearch, multi-region DR, fine-tuning, languages beyond EN/HI/Hinglish, authenticated banking data, transactions.

---

## 7. Demo script → build dependency map

| # | Demo beat | Requires |
|---|-----------|----------|
| 1 | Embed via one script tag on mock AU page | `packages/widget` loader + config |
| 2 | Hinglish voice question → cited answer with fact chips | normaliser, multilingual embedding, retrieval, fact registry, verifier, SSE |
| 3 | Multi-page comparison | retrieval multi-query + facts + comparison view |
| 4 | "Block my card" → secure handoff | intent router + templates |
| 5 | Injection attempt → refused + logged | input guard + output guard + audit/message log |
| 6 | Not-on-site question → cannot-find + nearest pages | retrieval threshold + fallback template + gap log |
| 7 | Admin: crawl → conflict → resolve → publish config → rollback | worker + admin + config/index pointers + audit |
| 8 | Benchmark dashboard + load-test chart | eval package + k6 |
| 9 | Cost per interaction | `messages.est_cost_usd` + dashboard |

---

## 8. Decisions (repo-specific, one trade-off each)

| Decision | Chosen | Alternative | Why |
|----------|--------|-------------|-----|
| Project name | **Sahaj** (product) · `@sahaj/*` (packages) · repo `sahaj` | "AU Discovery", "Sahayak", "Sahaj AI" | Already the identity across every context doc; means "simple/effortless" (सहज) and matches the tagline; short, brandable, not bank-locked, zero rename churn. |
| Package manager | **pnpm via corepack** | npm workspaces | Turborepo + context assume pnpm; corepack needs no global install. |
| ORM / DB access | **`pg` + plain SQL migrations** (`db/migrations`) | Drizzle/Prisma | `data-model.md` is SQL-first; append-only rules + pgvector/RRF are clearer in SQL; fewer generated abstractions for agents to drift on. |
| API framework | **Fastify + Zod (`zod-to-openapi`)** | Express/Nest | Contract-first generation, SSE support, low overhead; matches API contract §Contract tests. |
| LLM/embeddings/rerank | **Provider interface, mock default, Bedrock env switch** | Wire Bedrock now | No AWS creds present; deterministic offline dev/tests; Bedrock validated by Day 12 without blocking FE/BE. |
| Queue | **Adapter: local Postgres job table \| SQS+DLQ** | Kafka / Redis queue | One code path locally and in AWS; SQS is the documented choice; no new local infra. |
| Object snapshots | **Adapter: local `./var/snapshots` \| S3** | S3 only | Keeps `docker compose up` sufficient for the slice. |
| Widget streaming | **`fetch` + `ReadableStream` over SSE** | `EventSource` | `POST /v1/chat` needs JSON body + `x-sahaj-key`/auth headers; `EventSource` cannot send them. |
| Widget framework | **Lit + Shadow DOM** | React in Shadow DOM | Loader < 20 KB gz, small runtime, CSS isolation, matches `ui-and-flow.md §7`. |
| Admin framework | **React + Vite (+ shadcn/ui later)** | Next.js | Static S3/CloudFront deploy; no SSR requirement; Phase 3 only. |
| Test runner | **Vitest + Supertest/undici** | Jest | ESM-native, fast, shares TS config. |
| Vector index | **pgvector HNSW** | OpenSearch | ~30k chunks / ~120 MB; one DB; documented scale-out path. |
| Seeding conflicts | **Synthetic contradiction mirror** | Rely on real conflicts | Makes D3 detection measurable and demoable on demand. |

---

## 9. Budgets & numbers (design targets)

**Latency budget (p95, warm cache miss):**
| Stage | Budget |
|-------|--------|
| Input guard + PII scrub + normalise | 60 ms |
| Language ID + intent | 120 ms |
| Contextualise follow-up (small model, only multi-turn) | 250 ms |
| Embed query | 80 ms |
| Hybrid retrieve + RRF | 180 ms |
| Rerank top-40 → 8 | 250 ms |
| Generate first token (Bedrock) | 900 ms |
| **TTFT total** | **≤ 2 s target (budget 1.84 s)** |
| Verify + output guard (per answer) | 400–800 ms |
| **Full answer p95** | **≤ 6 s** |

Search-only fallback must return in **≤ 800 ms** (retrieve + snippets, no LLM).

**Capacity (from `architecture-flow.md §3`):** 100k sessions/day · 400k turns/day · ~4.6 avg QPS · 50 QPS peak · ~500 concurrent SSE · 30k chunks · ~120 MB vectors.

**Cost:** `est_cost_usd` recorded per message; report CPI at 10k/100k/1M interactions/month with real Bedrock prices filled on Day 17. Levers: semantic cache (target 30–40% hit), model tiering (small for guard/intent/verify), top-6 chunks, skip generation for templated intents. **Placeholder target:** ≤ $0.01 per interaction at 100k/month until real prices replace it.

**Widget budget:** loader < 20 KB gz; Lighthouse delta ≤ 2 pts; no layout shift; ≥ 44 px targets; contrast ≥ 4.5:1.

---

## 10. Risks & mitigations (repo-specific)

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| pnpm absent on Windows | Certain | `corepack enable pnpm` (Node 22); commit `packageManager` field. |
| No AWS sandbox creds early | High | Mock adapter default; Bedrock validation is a Day 12 milestone, not a Day 10 dependency. |
| AU crawl blocked/rate-limited | Medium | Polite crawl (2 req/s/host), custom UA, fixed egress in AWS; snapshot/seed fallback for demo. |
| Solo scope overrun | High | Cut line §6 enforced; Phase 3 surfaces are "should", not "must". |
| Hinglish quality gap | Medium | Day 11 embedding bake-off; normaliser; per-language bench gate; report parity honestly. |
| PDF table extraction errors | Medium | Low-confidence facts → `needs_review`, never templated; show "not found on site". |
| Verifier false pass/fail | Medium | Report verifier precision/recall on labelled sample; fail-closed to `cannot_find`. |
| FE/BE contract drift | Medium | H1/H2 mocks mandatory; OpenAPI generated from Zod; CI contract tests. |
| Windows CRLF/encoding | Medium | `.gitattributes` LF for SQL/JSON/MD; UTF-8; Devanagari font test. |
| Bench gaming / hidden set | Medium | Frozen `dataset_version`, no tuning on held-out, judge ≠ generator family; hidden adversarial set reported honestly. |
| Demo-day LLM throttling | Medium | Pre-warm, semantic cache, search-only fallback rehearsed, offline demo video. |

---

## 11. Immediate next actions (awaiting execution approval)

1. **Bootstrap:** `git init`, `corepack enable pnpm`, workspace config, `.gitattributes` (LF), `.env.example`, `docker-compose.yml` — *no product logic*.
2. **Contract first:** `packages/types` v0 exactly from `api-contract.md` (enums + SSE + errors + WidgetConfig) and generate OpenAPI; ship fixtures.
3. **Skeleton:** Fastify `/v1/health` + error middleware + requestId; worker stub; widget launcher against mock; bench harness skeleton. Then run Phase 1 handoffs H1–H6.

**Definition of Ready for Phase 1:** context committed · toolchain verified · H1 schema merged · compose DB up · 10 seed questions chosen · mock adapter contract tests passing.

---

## 12. Planning-agent output (required 5 lines)

- **What changed:** Added `.context/` (authoritative files + official PDF) and wrote `build-plan.md`: repo layout, contract-first handoffs, dependency-ordered phases, budgets, cut line, risks.
- **Why:** Greenfield repo with no code; `implementation-plan.md` is team/deliverable-level, not an executable repo order. This converts the strategy into mocks-first, dependency-sequenced work that a solo human + agents can run.
- **Handoffs impacted:** H1–H13 defined with due hours and mocks; `packages/types` gates every consumer; `packages/ai`/`packages/guard` are shared by API + worker.
- **Risk:** Solo scope vs 11-day window; mitigated by the §6 cut line and mock-first LLM adapter (no AWS creds present).
- **Next step:** On approval, execute §11 items 1–3 (bootstrap + `packages/types` + health/error skeleton), then start Phase 1.
