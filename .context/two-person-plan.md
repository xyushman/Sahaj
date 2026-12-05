# Two-Person Parallel Plan — Sahaj

> Companion to `build-plan.md §5.5`. Goal: **two people code in parallel in every phase**, with a hard phase gate before moving on. No one waits for the other.
> **Start:** Phase 1 on **10 Dec 2026** (shift earlier if you start before the idea-phase deadline; phases are day-relative as well as dated).
> **Roles:** **A = Trust Core** (backend/ML/Postgres) · **B = Experience & Assurance** (full-stack/UI/eval/security). If skills differ, swap the letters, not the boundaries.

---

## 0. Rules that make parallelism work

1. **Contract before code, every phase.** The phase opens with a 30-min contract sync; `packages/types` + OpenAPI + fixtures are the only shared interface. Schema change = one PR, both approve.
2. **Mock first.** The consumer never waits: B uses `packages/types/fixtures` + MSW mock; A uses seed data before the crawler is ready.
3. **Directory ownership, no cross-editing.** A owns server/data/infra; B owns surfaces/guard/eval. Root configs and CI are A's; README/report are B's; `.context` is the planner's.
4. **Trunk-based, short-lived branches.** `feat/core-*` (A), `feat/ux-*` (B); merge to `main` at least daily behind feature flags. No long-running branches.
5. **Feature flags for unfinished paths.** `verifier`, `facts`, `semanticCache`, `voice`, `journeys` default off until their gate passes.
6. **Phase gate = demo-able increment.** Do not start Phase N+1 until the gate checklist is green. If a gate slips, cut from the bottom of `build-plan.md §6`, not from the gate.
7. **15-min daily sync:** what merged · what's blocked · contract changes · gate status. Anything cross-owner becomes a mock or a tiny PR, never a meeting.

---

## 1. Phase map (step-by-step)

| Phase | Dates | Theme | Parallel? | Gate |
|-------|-------|-------|-----------|------|
| 0 | Dec 5–9 | Prep & idea submission | Both split research/deck | Deck submitted, dataset v0, contract locked |
| 1 | Dec 10 | Contracts & skeletons | A = types/API/DB; B = widget/mocks/eval skeleton | `docker compose up` + `pnpm dev`; widget ↔ mock; contract test green |
| 2 | Dec 11–12 | Thin vertical slice | A = crawl→index→retrieval→SSE; B = chat UI + bench | **10 cited answers E2E** |
| 3 | Dec 13–15 | Trust core | A = verifier/facts/intent/full crawl; B = guard/admin shell/bench v1 | Bench v1 ≥200, cannot-find/handoff correct, injection refused |
| 4 | Dec 16–17 | Surfaces & ops | A = admin APIs/rate limit/cache/rollback; B = admin UI/journeys/embed | Demo beats 1–4 work end-to-end |
| 5 | Dec 18–19 | Proof & hardening | A = load hooks/perf/fixes; B = bench 360/red-team/k6/report | All 9 demo beats + evidence |
| 6 | Dec 20 | Freeze & submit | A = deploy/tag/runbook; B = deck/video/submit | Submitted before 23:59 |

---

## Phase 0 — Prep & idea submission (Dec 5–9)

Both still produce idea-phase outputs; coding starts Phase 1.

| A (Trust Core) | B (Experience & Assurance) |
|---|---|
| Sitemap spike: fetch `sitemap.xml`, count URLs, sample 20 HTML + 5 PDFs, note robots/exclusions | Widget + admin mocks (Figma/HTML), 6 suggested questions per language |
| Embedding candidates + Hinglish query samples; crawl feasibility note | 40 benchmark questions (EN/HI/Hinglish) + judge rubric draft |
| Fact Registry example on 3 real products (≥4 attributes each, with anchors) | Security/red-team case list v0; deck visuals; demo script beats |
| Architecture diagram numbers (latency/cost/capacity) | Deck assembly + dry-run |

**Handoff at end of Phase 0:** `dataset_v0.json` (B → A for retrieval gold), `crawl-spike.md` (A → B for copy), deck submitted.
**Gate:** sitemap crawl feasible or snapshot fallback agreed; contract markdown locked.

---

## Phase 1 — Contracts & skeletons (Dec 10, 1 day)

**Parallel start:** B does not wait for A's types. B starts on design tokens, demo host page, and Storybook while A builds schemas; B consumes `packages/types` by hour 4.

| A — Trust Core | B — Experience & Assurance |
|---|---|
| `git init` workspace, pnpm/Turborepo, lint/tsconfig, `.gitattributes` (LF) | `packages/widget` scaffold (Lit + Vite lib build), Shadow DOM root, CSS variables |
| `docker-compose.yml` (pgvector pg16 + redis 7), `.env.example`, migration runner | Demo host page mimicking AU site; script-tag loader placeholder |
| `db/migrations` from `data-model.md`; seed site key + 10 demo pages | Storybook/MSW mock server from `packages/types` fixtures |
| **H1** `packages/types` v0: all enums + session/chat/SSE/error/widget-config Zod schemas | Launcher + panel shell, language toggle, disclaimer, empty/skeleton states |
| **H2** OpenAPI generation + `GET /v1/health`, `POST /v1/sessions`, error middleware + requestId | **H10a** `packages/eval` runner skeleton + `dataset_v0` loader |
| **H6** `POST /v1/chat` SSE stub with scripted events | Guard contract tests: PII cases table (OTP/PIN/CVV/card/Aadhaar/PAN) |

**Phase contract:** SSE event names/shape (`meta/status/token/segment/citations/followups/handoff/done/error`), error shape, `WidgetConfig`.
**Gate:** `docker compose up` + `pnpm dev`; widget streams from mock; `pnpm test:contract` green; both merge to `main` daily.

---

## Phase 2 — Thin vertical slice (Dec 11–12, 2 days)

| A — Trust Core | B — Experience & Assurance |
|---|---|
| Crawler MVP: sitemap → fetch → extract → chunk → deterministic mock embeddings → **index v1** (~100 pages) | SSE client via `fetch` + `ReadableStream` (POST, headers) with retry/abort |
| **H5** `GET /v1/search` on real data; hybrid FTS + pgvector + RRF | Answer card: streamed text, receipts drawer, fact chips placeholder |
| **H7** chat pipeline v1: retrieve → mock generate → segments + citations → verdict | All UI states: streaming / answered / cannot-find / handoff / degraded / error |
| Citation payload (`title,url#anchor,snippet,lastVerified,pageType`) from chunks | Voice input (Web Speech) + editable transcript; language toggle wiring |
| Cache + per-request trace fields (`latency_ms`, tokens) in message record | **H10b** 60-case bench runs against staging; first report JSON |
| Stable `index_version` in every response + answer payload | Guard v1 start: PII/credential scrubber + unit tests (pure functions) |

**Phase contract:** `chunks` row shape, `/v1/search` response, segment/citation JSON, `done.verdict`.
**Gate (Checkpoint 1):** 10 sample questions answered end-to-end with working citation links; widget handles all states without white screen; bench report generated.
**If behind:** ship 30 pages instead of 100; keep rerank off; citations still mandatory.

---

## Phase 3 — Trust core (Dec 13–15, 3 days)

| A — Trust Core | B — Experience & Assurance |
|---|---|
| Verifier: per-segment entailment + numeric/date/unit check; regenerate once → drop → cannot-find <50% | **H8** `packages/guard` v1: PII/credential scrub, injection heuristics/classifier, output phrase + link allow-list, no-instruction-from-content tests |
| Intent router: INFO / COMPARE / ELIGIBILITY / JOURNEY / SECURE_ACTION / HUMAN_HELP / ADVICE / OUT_OF_SCOPE / ABUSE + templates | Red-team suite v1 (≥40): direct/indirect injection, prompt extraction, Hindi/Hinglish, encoded payloads |
| Fact Registry extraction for rates/fees/min-balance/eligibility; `needs_review` low-confidence | Admin shell: crawl dashboard (runs/jobs/failures), status polling, retry button (against mock/read APIs) |
| Full ~3,000-page crawl + PDFs; dedupe/redirect/canonical; conflict + stale detection; synthetic conflict mirror | **H10c** bench v1 ≥200 cases run; per-language/category table; baseline recorded |
| Hinglish normaliser + language ID + embedding bake-off; multi-turn contextualiser | A11y foundations: focus trap, `aria-live`, labels, contrast, reduced motion, 44px targets |
| Blue-green publish + `active_index_version` pointer | Fact-chip + comparison components against fact fixtures |

**Phase contract:** `guard` function signatures; `facts`/`conflicts` schema; answer JSON (segments/claims/verdict/confidence); admin read endpoints.
**Gate (Checkpoint 2):** bench v1 baseline; cannot-find, handoff, refusal, injection demo all correct; no unsupported claim ships.
**If behind:** drop PDF table extraction to "not found", keep HTML; reduce red-team to 25 cases; never disable numeric check.

---

## Phase 4 — Surfaces & ops (Dec 16–17, 2 days)

| A — Trust Core | B — Experience & Assurance |
|---|---|
| **H11** admin read/write APIs + **audit_log in same transaction** (crawl trigger/retry, url rules, conflicts patch, gaps) | Admin UI wired to real APIs: Crawl, Content Health (side-by-side diff), Gaps, Config draft/publish/rollback, Keys, Eval, Audit |
| **H12** config versions + index rollback endpoints; pointer flip | Guided journeys (Find account, Compare) + comparison table from facts; "Explain simply" |
| Rate limiter (Redis token bucket: IP 30/min, session 15/min, site key budget) + `429 Retry-After` | Suggested questions + debounced autocomplete (≤8) |
| Circuit breaker → **search-only fallback**; semantic cache keyed by `index_version`; metrics/EMF logs | Embed packaging: `sahaj.js` (<20 KB gz) + `npm i @sahaj/widget`; SRI; demo host integration |
| OpenAPI docs at `/v1/docs`; contract tests (Schemathesis) | Voice polish, mobile sheet, Lighthouse before/after, widget events API |

**Phase contract:** admin OpenAPI + role matrix; `WidgetConfig` publish/rollback; degraded-mode response shape.
**Gate:** demo beats 1–4 run end-to-end (script embed → Hinglish cited answer → comparison → secure handoff); rollback <1 min.
**If behind:** cut journeys to one, cut autocomplete; keep embed + admin rollback.

---

## Phase 5 — Proof & hardening (Dec 18–19, 2 days)

| A — Trust Core | B — Experience & Assurance |
|---|---|
| Fault-injection hooks (kill task mid-stream, throttle LLM); autoscaling config + health checks | Full bench ≥360 + human double-score 60 (Cohen's κ) + ablations (`no-verifier`, `vector-only`, `no-hybrid`, `no-normalise`) |
| Latency/cost instrumentation per stage; top-10 failure root-cause fixes | Red-team final ≥80; ASR report; fixes verified with A |
| Load support: SSE connection caps, queue depth, DB read path; staging deploy | **H13** k6 ramp 10→500 + 10× spike + soak; charts; Lighthouse + a11y audit |
| Security fixes from red-team; secrets/headers check; rate-limit tuning | Cost-per-interaction table (10k/100k/1M) + benchmark report + limitations section |

**Phase contract:** metrics names, report JSON schema, staging reset script.
**Gate:** all 9 demo beats + load chart + benchmark report + cost table; no metric regression >2 pts.
**If behind:** bench 240 instead of 360; skip soak; still report honestly.

---

## Phase 6 — Freeze & submit (Dec 20)

| A — Trust Core | B — Experience & Assurance |
|---|---|
| Feature freeze, tag release, deploy staging/prod, index+config pinned, runbook | Final deck (benchmark-first), 3-min demo video backup |
| Offline fallback test (search-only + static FAQ), canary check | README: architecture, setup, benchmark reproduction, limitations |
| Final smoke: health, 10 questions, rollback drill | Submit before **23:59 IST** |

**Gate:** submission confirmed; demo works with LLM disabled (search-only) and with Bedrock enabled.

---

## 2. Why both stay busy (dependency table)

| B needs from A | A's mock/fallback that unblocks B | B's parallel work before it exists |
|---|---|---|
| Types/SSE schemas | Markdown contract + fixtures (Phase 1, hour 0) | Design tokens, host page, Storybook |
| `/v1/chat` real stream | Scripted SSE stub (Phase 1) | Renderer, states, voice |
| `/v1/search` | Seed chunks + fixture JSON (Phase 1–2) | Search bar, results, receipts |
| Admin APIs | OpenAPI mock (Phase 3) | Admin layout, tables, diff view |
| Config/index rollback | Mock pointer endpoints | Rollback UX, confirm dialogs |
| Facts | Seed fact fixtures (Phase 3) | Fact chips, comparison table |
| Deployed staging | Local compose + staging deploy Phase 4 | k6 scripts, report templates |

| A needs from B | B's deliverable | A's parallel work before it exists |
|---|---|---|
| Guard functions | `packages/guard` interface stub + tests (Phase 2–3) | Call-site wiring behind flag |
| Benchmark data | `dataset_v0` + gold sources (Phase 0–2) | Retrieval eval harness hooks |
| Red-team cases | Case list (Phase 3) | Fix pipeline without guard dependency |
| UI evidence for demo | Widget + admin UI | API correctness, facts, verifier |
| Load scripts | k6 scripts (Phase 5) | Instrumentation, autoscaling |

---

## 3. Ownership & merge discipline

```
A owns:  apps/api/**        apps/worker/**     packages/types/**   packages/ai/**
         db/**             infra/**           scripts/seed/**     root configs + CI

B owns:  packages/widget/** apps/admin/**     packages/guard/**  packages/eval/**
         apps/demo-host/**   scripts/k6/**     README.md          reports/**
```

- **Shared read, single writer:** B reads A's schemas; only A edits `packages/types` (B requests changes via PR).
- **PR size:** ≤ 400 lines, one concern, gate-relevant. Both review each other's PRs daily.
- **Definition of Done:** matches `api-contract.md` · Zod-validated · guarded · audit-logged (admin) · test · metrics · no PII · bench not regressed.
- **Conflict avoidance:** never both touch `package.json` in the same hour; A merges root changes, B rebases.

---

## 4. Phase-gate checklist (copy into standup)

- [ ] Contract for this phase merged in `packages/types` + fixtures updated
- [ ] Both tracks merged to `main` behind flags
- [ ] Gate demo executed (listed per phase)
- [ ] No blocker older than 24 h; slippage logged with cut decision
- [ ] Security check on new input/output paths
- [ ] Bench delta recorded (if answers changed)
- [ ] Next phase contract sync scheduled (30 min)

---

## 5. Cut ladder (when a phase slips)

1. Reduce dataset/scope within the phase (pages, bench size, red-team size).
2. Cut "should ship" items in this order: voice → autocomplete → journeys (keep one) → comparison → semantic cache → admin conflicts UI.
3. Never cut: receipts, verifier + numeric check, cannot-find, secure handoff, injection guard, embed, rollback, bench evidence.
4. If Track A slips, move B onto **integration testing + dataset/gold labels + red-team** — do not move B into core retrieval.

---

## 6. Output of this plan

- **Two parallel tracks** with disjoint directories and mock-first handoffs.
- **Six phase gates**, each demo-able, so progress is visible and reversible.
- **No idle time:** every A dependency has a B-side task, and vice versa.
- **Single source of truth:** phase contracts live in `packages/types`; the markdown contract is the tie-breaker.
