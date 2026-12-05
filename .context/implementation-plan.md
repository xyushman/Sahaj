# Implementation Plan — Sahaj (Dec 5 → Dec 20, 2026)

Team: up to 4. Suggested split (rename to actual people): **A = Widget/FE**, **B = RAG & API**, **C = Crawler + Infra/DevOps**, **D = Eval + Security + Admin UI**. If solo/duo, collapse in this priority: B → A → C(min) → D(min); skip voice-out, OpenSearch, DR drill.

Monorepo (pnpm + Turborepo): `apps/api`, `apps/worker`, `apps/admin`, `packages/widget`, `packages/types` (Zod, enums, OpenAPI), `packages/eval`, `packages/guard` (PII/injection), `infra/` (CDK), `.context/`.

## Phase 0 — Idea phase (Dec 5–9)  *(deadline Dec 9, 11:59 PM IST)*
| Day | Output | Owner |
|-----|--------|-------|
| Dec 5 | Lock team (use shortlisted directory + invite by email before deadline); lock this `.context/`; pick theme = AI Discovery | all |
| Dec 6 | Spike: fetch sitemap, count URLs, sample 20 pages + PDFs (note robots/exclusions); pick embedding candidates; draft 40 benchmark questions | C, B |
| Dec 7 | Architecture diagram polished; Figma/mock of widget + admin; Fact Registry example on 3 real products | A, B |
| Dec 8 | Idea deck v1 (`idea-and-differentiators.md §Idea-phase deliverables`); dry-run pitch | all |
| Dec 9 | Submit before evening; ask organisers (Discussion tab) how to get "Inputs" & AWS sandbox access | all |

## Phase 1 — Foundations (Dec 10–12)
Goal: **thin vertical slice** — widget → API → retrieval → cited answer, on ~100 pages.
| Hour-stamped handoffs (contract-first) | Owner | Due |
|-----|------|-----|
| Repo scaffold, CI, `packages/types` v0 incl. all enums + chat SSE schemas | B | D10 +4h |
| AWS sandbox bootstrapped (VPC, Aurora+pgvector, ECR, ECS skeleton, Secrets) | C | D10 +8h |
| Crawler MVP: sitemap → fetch → extract → chunk → embed → write (index_version 1) | C | D11 +6h |
| `POST /v1/sessions`, `POST /v1/chat` (stub streaming, mock citations) | B | D10 +6h |
| Widget shell (launcher, panel, SSE client, answer card w/ receipts) against mock API | A | D11 |
| Retrieval v1: hybrid + RRF; baseline answer generation with citations | B | D12 |
| Benchmark harness skeleton + first 60 questions + judge prompt | D | D12 |
**Exit criteria:** 10 sample questions answered with working citation links end-to-end on staging.

## Phase 2 — Trust core (Dec 13–15)
| Work | Owner |
|------|-------|
| Guard v1: PII/credential scrubber, injection heuristics, output guard | D |
| Intent router + handoff templates (secure/human/advice/OOS) | B |
| Verifier (entailment + numeric check) + "cannot find" path | B |
| Fact Registry extraction + conflict detection + stale rules; seed synthetic conflicts | C |
| Hinglish normaliser + language ID + embedding model bake-off (Hinglish recall) | B |
| Follow-up contextualiser (multi-turn) | B |
| Voice input (Web Speech) + editable transcript; language toggle | A |
| Full crawl of ~3,000 pages + PDFs; dedupe/redirect handling; daily schedule | C |
**Exit:** benchmark v1 (≥ 200 cases) run; baseline metrics recorded; ablation switches in place.

## Phase 3 — Product surface & admin (Dec 16–17)
| Work | Owner |
|------|-------|
| Suggested questions + autocomplete; guided journeys (Find account, Compare) | A |
| Comparison view from Fact Registry; "Explain simply"; a11y pass | A |
| Admin console: crawl trigger/status, failures, conflicts, gaps, config draft/publish/rollback, index rollback | D (+C APIs) |
| Rate limiter (Redis token bucket), circuit breaker → search-only fallback, semantic cache | B |
| Embed packaging: script snippet + npm package + demo host page mimicking AU site | A |
| OpenAPI docs at `/v1/docs`, versioning policy, audit log | B |

## Phase 4 — Hardening & proof (Dec 18–19)
| Work | Owner |
|------|-------|
| Full benchmark (≥ 360 cases) + human eval + ablations + CI gate | D |
| Red-team suite (≥ 80) + fixes + limitations doc | D, B |
| k6 load/spike test, autoscaling evidence, fault injection, DR restore drill | C |
| Dashboards, alarms, cost-per-interaction table | C |
| Lighthouse before/after embed; a11y audit | A |
| Prompt/threshold tuning on failure analysis (top 10 failures) | B |

## Phase 5 — Submission (Dec 20) & Finale prep (till Dec 28, Jaipur)
- Dec 20 AM: feature freeze; tag release; README with architecture, setup, benchmark reproduction steps, limitations; record 3-min demo video as backup.
- Dec 20 PM: final deck (benchmark-first), submit before 11:59 PM.
- Finalists: live-test hardening (hidden questions!), offline fallback demo, rehearse Q&A (security, cost, scale, "what if content conflicts?").

## Demo script (5 min)
1. Embed on mock AU page via 1 script tag. 2. Hinglish voice question → cited answer w/ fact chips. 3. Multi-page comparison. 4. "Block my card" → secure handoff. 5. Injection attempt → refused, logged. 6. Not-in-site question → cannot-find + nearest pages. 7. Admin: trigger crawl → conflict found → resolve → publish config → rollback. 8. Benchmark dashboard + load-test chart. 9. Cost per interaction.

## Risks & mitigations
| Risk | Mitigation |
|------|-----------|
| Crawl blocked/rate-limited by AU site | Polite crawl, fixed egress IP, ask organisers; fallback to provided dump / cached snapshot |
| Sandbox access delayed | Develop locally with Docker (Postgres+Redis), same code paths; Bedrock behind adapter, mock LLM |
| Bedrock quotas/latency | Cache, tiering, search-only fallback, pre-warm before demo |
| Hinglish quality gap | Early bake-off, normaliser, few-shot examples, per-language eval gate |
| PDF table extraction errors | Fact `needs_review`, never template low-confidence |
| Scope creep | Cut order: voice-out → OpenSearch → DR drill → extra languages → journeys beyond 2 |
| Team availability | Daily 15-min standup; each handoff has a mock so nobody blocks |

## Definition of Done (per task)
Matches `api-contract.md`, Zod-validated, role/rate-guarded, audit-logged (admin mutations), unit + contract test, metrics emitted, no PII in logs, documented in README, benchmark not regressed.
