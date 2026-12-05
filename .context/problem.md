# Problem — AI Discovery Challenge: Conversational Search Assistant

**Event:** AUreka (AU Small Finance Bank) · Idea phase Dec 3–9 · Prototype Dec 10–20 · Grand Finale ~Dec 28, Jaipur (mandatory for finalists)
**Prizes:** ₹5L / ₹3L / ₹2L + pre-placement interview for winners & top performers.

## One-liner
3,000+ pages of products, fees, policies, FAQs and regulatory disclosures → customers can't find answers. Build an assistant that answers **only from approved website content, with citations**, embeddable via script/npm, safe for a regulated bank, production-scale.

## Task map (Must = 5, Good = 1)
| Task | Requirement summary | Where in our design |
|------|--------------------|---------------------|
| T1 Content pipeline | Sitemap crawl, redirects/dupes/exclusions, ≥ daily refresh, stale/conflict detection, admin trigger + status | `architecture-flow.md §4`, `data-model.md` |
| T2 Grounded answers | Multi-page retrieval, follow-ups, "can't find" state, no invention, route to secure channel/human | `architecture-flow.md §5`, Fact Registry, Verifier |
| T3 Multilingual + voice | EN/HI/Hinglish, typos, voice input (output optional), consistent quality | Hinglish normaliser, multilingual embeddings, `eval-plan.md` |
| T4 Security & RAI | Layered prompt-injection defence, no credentials/PII, info ≠ advice, no transactions | `security-and-responsible-ai.md` |
| T5 UI + integration | Responsive, accessible, suggested Qs, journeys, embeddable widget, versioned APIs, rollback | `ui-and-flow.md`, `api-contract.md` |
| T6 Cloud ops (good-to-have) | Scaling, LB, queues, cache, rate limit, monitoring, cost/interaction, envs, HA/DR | `ops-and-infra.md` |

## Minimum functional expectations (checklist for demo)
- [ ] Natural-language Q&A from approved content
- [ ] Source links on every answer
- [ ] Follow-up questions keep context
- [ ] Explicit "cannot reliably find" state
- [ ] Never invents rates/charges/policies/commitments
- [ ] Redirects to official page/support channel when needed
- [ ] Visible prompt-injection resistance
- [ ] Concurrent users handled (load test evidence)
- [ ] Practical embed mechanism (script snippet + npm)
- [ ] Measurable quality + performance evidence (benchmark report)

## Evaluation is the real differentiator
Jury expects a **reproducible benchmark** covering: simple / complex / ambiguous / multi-turn, comparison & eligibility, multi-page, typos & colloquial, out-of-scope, adversarial. Metrics: correctness, citation accuracy, retrieval relevance, completeness, hallucination rate, refusal/escalation accuracy, latency, per-language performance, human evaluation. **Hidden adversarial questions + a sudden concurrency spike will be tested.**

## Provided resources
Per-team isolated AWS sandbox (credits, Bedrock, ChatGPT API, deployment templates, cost controls, temp credentials). Content source: AU Bank public site + sitemap, **authorised content only**.

## Hard constraints
- Only authorised public URLs. Respect robots.txt/exclusions.
- Never collect credentials, account numbers, PINs, passwords, OTPs, CVVs.
- Never perform or claim to perform transactions. Never give personalised financial advice.
- Document jailbreak limitations honestly (nobody is jailbreak-proof).
