# Idea — Sahaj: "Search that shows its receipts"

## Positioning
Every team will build *crawl → embed → RAG → chatbot*. That's table stakes. Banks don't fear a chatbot that can't answer — they fear one that **answers wrong with confidence**. Sahaj is built around **provable correctness** and gives AU a second payoff: it **audits its own website while serving customers**.

## The 8 differentiators

| ID | Name | What it is | Why judges care |
|----|------|-----------|-----------------|
| D1 | **Receipts** | Answers are split into claims; each claim carries chunk-level citations (page title, URL, section anchor, "last verified" time). A **Verifier** (entailment check) drops or rewrites any claim not supported by its cited chunk. | Directly attacks hallucination rate — the #1 metric |
| D2 | **Fact Registry** | Rates, fees, limits, eligibility, tenure, documents are extracted at index time into typed facts `{product, attribute, value, unit, effective_date, source}`. Numbers in answers are **templated from facts** and every number in LLM output is regex-checked against cited chunks. | "Never invent rates/charges" becomes an enforced invariant, not a prompt wish |
| D3 | **Content Health Console** | Admin dashboard: conflicting values across pages (e.g., FD rate 7.25 on page A vs 7.50 on page B), stale pages, broken links/redirect chains, duplicates, and a **Content Gap report** (top unanswered customer questions). | Turns the project into a real tool for AU's content/compliance team — solves Task 1 "conflicting content" and delivers ROI beyond chat |
| D4 | **Hinglish-native pipeline** | Language ID → transliteration/spell-normalisation → canonical English retrieval query → answer in the user's own language/script. Multilingual embeddings so Hindi/Hinglish queries hit English pages directly. | Real Indian-banking users write "mera account freeze kyu hua" |
| D5 | **Secure Handoff Router** | Intent classifier separates INFO vs SECURE_ACTION (block card, dispute, balance) vs HUMAN_HELP vs ADVICE. Secure intents never reach generation; user gets the right official page / support channel with a one-line reason. | Task 2 + Task 4 in one mechanism; zero chance of leaking into transactions |
| D6 | **Guided Journeys (non-advice)** | "Which savings account suits me?" becomes a 3-question wizard (salary vs savings, digital vs branch, balance habits). Result = side-by-side **published criteria** with receipts, labelled "information, not advice". | Handles the sample test question safely and looks great in a demo |
| D7 | **Zero-friction embed** | `<script src=…/sahaj.js data-key=…>` → Shadow-DOM web component (< 20 KB gz loader, lazy chunks), CSS-variable theming, no global CSS leakage, no layout shift. Also `npm i @sahaj/widget`. | Task 5 + "minimal impact on website performance" |
| D8 | **Bench-in-CI** | Evaluation harness (≥ 300 questions × 3 languages) runs on every merge; results published to a dashboard with confidence intervals. Regression = red build. | "Reproducible, measurable evidence" is explicitly scored |

## Real-world story (use in pitch)
> A customer in Jaipur types *"fd pe interest kitna milega senior citizen ko"*. Sahaj normalises it, finds the FD rate table (a PDF + an HTML page), notices both agree, answers in Hinglish with the rate pulled from the Fact Registry, shows two receipts, and offers "Compare with Savings" and "Open FD — official page". Meanwhile, when the two pages disagreed last week, the content team got an alert before any customer saw a wrong number.

## What we deliberately do NOT do
- No account lookups, balances, transactions (out of scope + regulatory risk).
- No "recommendations" phrased as advice.
- No scraping of non-authorised/internal URLs.
- No fine-tuning the base LLM (cost/time; RAG + verifier gives more control).

## Idea-phase deliverables (due Dec 9, 11:59 PM IST)
Platform said no fixed PPT format. Submit a 8–10 slide deck:
1. Problem & customer pain (use 3,000-pages stat)
2. Sahaj in one sentence + demo screenshot/mock
3. Differentiators D1–D8 (one visual)
4. Architecture (the diagram from `architecture-flow.md §2`)
5. Grounding pipeline: Guard → Intent → Retrieve → Generate → Verify → Guard
6. Multilingual/voice approach
7. Security & Responsible AI layers + honest limitations
8. Evaluation plan (metrics + targets)
9. Scale & cost per interaction
10. Roadmap Dec 10–20 + team roles
