# Sahaj — AUreka Context Index

> **Sahaj** (सहज = "simple, effortless"): a trust-first conversational search layer for AU Small Finance Bank's website.
> Tagline: *Ask AU anything — in any language — with receipts.*

Drop this folder into the repo as `.context/`. These files are the **single source of truth** for humans and AI coding agents.

| # | File | Purpose | Read when |
|---|------|---------|-----------|
| 1 | `problem.md` | Problem statement distilled, scoring map, constraints | Day 0, every new teammate |
| 2 | `idea-and-differentiators.md` | The unique idea, why it wins, pitch outline | Idea phase submission |
| 3 | `architecture-flow.md` | HLD, data flows, capacity math, trade-offs (System Design Interview protocol) | Before any infra/backend work |
| 4 | `data-model.md` | Postgres schema, index versions, fact registry | Before touching DB |
| 5 | `api-contract.md` | Public + admin APIs, SSE events, error shape, versioning | Before FE/BE handoff |
| 6 | `security-and-responsible-ai.md` | Threat model, layered guardrails, known limitations | Before merging anything AI-facing |
| 7 | `eval-plan.md` | Benchmark design, metrics, reproducibility | From Day 2 of prototype |
| 8 | `ui-and-flow.md` | Widget + admin UX, journeys, a11y | Before FE work |
| 9 | `ops-and-infra.md` | AWS layout, envs, CI/CD, DR, cost per interaction | Task 6 |
| 10 | `implementation-plan.md` | Day-by-day plan Dec 5 → Dec 20, owners, handoffs | Daily standup |
| 11 | `agent-rules.md` | System prompts for Planning / Execution / Security / Eval agents | Every AI invocation |
| 12 | `build-plan.md` | Repo-specific execution backlog: layout, handoff ledger, phases, budgets, MVP cut line | Before writing any code |
| 13 | `two-person-plan.md` | Phase-by-phase split for 2 people coding in parallel, with gates, mocks and ownership | When splitting work between 2 owners |

## Golden Rules
1. **No answer without receipts.** If it can't be cited, it isn't said.
2. **Numbers come from the Fact Registry, never from the LLM's memory.**
3. **Contract first.** Change `api-contract.md` before changing code.
4. **Measure everything.** If a claim isn't in the benchmark, it isn't in the pitch.
