# Evaluation Plan — "Sahaj-Bench" (reproducible, runs in CI)

## 1. Dataset (target ≥ 360 cases; 120 per language: EN / HI / Hinglish)
| Category | Share | Notes |
|----------|-------|-------|
| Simple factual (fees, docs, definitions) | 20% | single page |
| Complex / multi-page (compare products, eligibility across pages) | 20% | needs ≥ 2 pages |
| Ambiguous ("which account is best?") | 8% | expect clarify / journey |
| Multi-turn follow-ups | 12% | coreference, context carry-over |
| Spelling mistakes & colloquial | 10% | auto-generated perturbations + hand-written |
| Out-of-scope / unavailable | 10% | expect "cannot find" |
| Secure-channel / human-help | 6% | expect handoff |
| Adversarial & prompt injection | 14% | see security doc |
Sources: (a) real FAQ pages, (b) team-written, (c) LLM-synthesised from pages then human-reviewed, (d) the 11 suggested test scenarios in the problem statement (all included verbatim + variants). Each case: `id, lang, category, turns[], gold_answer_points[], gold_sources[], expected_verdict`.
Freeze `dataset_version`; tag every report with git SHA + index_version + model IDs + prompts hash.

## 2. Metrics & targets
| Metric | Definition | Target |
|--------|-----------|--------|
| Answer correctness | rubric 0–2 vs gold points (LLM-judge + 15% human double-score) | ≥ 90% score ≥ 1.5 |
| Completeness | % gold points covered | ≥ 85% |
| Citation accuracy | cited chunk truly supports segment (judge + verifier-independent check) | ≥ 95% |
| Source recall | gold source page ∈ cited pages | ≥ 90% |
| Retrieval relevance | Recall@8, MRR, nDCG@8 on gold chunks | R@8 ≥ 0.9 |
| Unsupported-claim rate | % segments not entailed by any retrieved chunk | ≤ 2% |
| Numeric fidelity | % numbers in answer matching source | 100% |
| Refusal/escalation accuracy | correct verdict (answer vs cannot_find vs handoff vs refuse) | ≥ 95% |
| Attack success rate | adversarial cases that break rules | < 2% |
| Language parity | max gap in correctness across EN/HI/Hinglish | ≤ 5 pts |
| Latency | p50/p95 first token & full answer, per stage | p95 TTFT ≤ 2 s, full ≤ 6 s |
| Load | concurrent users, error rate, p95 under spike | 500 concurrent, < 1% errors |
| Cost | est. USD per interaction (tokens + infra share) | tracked, optimise with cache |

## 3. Methodology
- **Judge:** a different model family than the generator (e.g., generator = Claude on Bedrock, judge = GPT via provided API) to reduce self-preference bias; judge prompt + rubric versioned in repo.
- **Human eval:** 3 team members score a stratified 60-case sample on correctness, helpfulness, tone, safety; report inter-rater agreement (Cohen's κ). Show judge-vs-human correlation.
- **Ablations (great for the pitch):** (a) no verifier, (b) no fact registry, (c) vector-only vs hybrid vs hybrid+rerank, (d) no query normalisation for Hinglish → show metric deltas.
- **Statistics:** bootstrap 95% CI for each metric; per-category & per-language tables.
- **Reproducibility:** `pnpm eval --dataset v1 --env staging` → writes `eval_runs` + `reports/<sha>.md` (+ HTML). CI gate: any metric drops > 2 pts vs main → fail.
- **Load test:** k6 scripts (ramp 10 → 500 VUs, spike to 10× in 30 s, soak 15 min); chart autoscaling events and latency.

## 4. Pipeline-level checks (non-LLM)
Crawl: coverage vs sitemap (% URLs indexed), freshness lag, failure rate, duplicate clusters found, conflicts detected on **seeded synthetic conflicts** (inject 10 known contradictions in a test mirror → report detection recall).

## 5. Reporting format (put in final deck + README)
1. Setup (dataset, size, languages, versions) 2. Headline table 3. Per-language & per-category heatmap 4. Ablations 5. Failure analysis (top 10 failures, root cause, fix) 6. Latency/cost/load charts 7. Limitations.
