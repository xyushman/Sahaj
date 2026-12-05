# Sahaj

**Ask AU anything — in any language — with receipts.**

Sahaj is a trust-first conversational search assistant for **AU Small Finance Bank**. It answers
questions about AU's **public** products, fees, documents and processes from indexed official
pages — in English, Hindi and Hinglish — and shows the exact source behind every claim.

> General information only. Sahaj never sees accounts, never performs transactions, never asks for
> OTP/PIN/CVV, and never gives personalised financial advice.

This repository is the hackathon build. Phase 1 (current) is a runnable vertical slice: real
contracts, real API, real Shadow-DOM widget, real guardrails — with curated content and a
deterministic mock AI provider so nothing needs external credentials to run.

---

## Quick start

```bash
# 1. Install
pnpm install

# 2. Optional: data services (needs Docker Desktop running)
pnpm db:up
pnpm db:migrate
pnpm db:seed

# 3. API (http://localhost:8080)
pnpm dev:api

# 4. Widget demo (http://localhost:5173)
pnpm dev:widget

# 5. Trust console (http://localhost:5174)
pnpm dev:admin
```

No `.env` is required. Copy `.env.example` to `.env` only when you want to change providers.

Verify the API:

```bash
curl http://localhost:8080/v1/health
curl -X POST http://localhost:8080/v1/sessions \
  -H "content-type: application/json" -H "x-sahaj-key: dev-site-key" \
  -d '{"pageUrl":"https://www.au.bank.in/","lang":"auto"}'
```

---

## Repository layout

```
apps/
  api/        Fastify API: sessions, chat (SSE), search, config, feedback, health
  worker/     Crawl/embed worker skeleton (Phase 2 fills the pipeline)
  admin/      React trust console: health, retrieval playground, guardrails, eval targets
packages/
  types/      Zod schemas + enums + fixtures — the single source of truth for contracts
  ai/         Provider interfaces: mock, Gemini, OpenAI-compatible (Grok), Bedrock stub
  guard/      PII scrubbing, injection scoring, output safety checks (no I/O)
  eval/       Sahaj-Bench types, dataset loader and report runner
  widget/     Lit + Shadow DOM embeddable assistant
deck/         Native PPTX build for the 10-slide idea-phase deck (pptxgenjs)
db/
  migrations/ Postgres 16 + pgvector schema (append-only versions, messages, audit)
  seed/       Deterministic local seed: site key, widget config, index pointer
scripts/      Migration + seed runners
.context/     Product, architecture, contract, security and plan docs
```

The rule that keeps the two workstreams unblocked: **enums and payload shapes live only in
`packages/types`**. Apps import them; nothing redefines them.

---

## How the AI layer is wired

Chat and embeddings are **separate providers** behind one interface, chosen by env:

```bash
CHAT_PROVIDER=mock        # mock | gemini | grok | openai | bedrock
EMBEDDING_PROVIDER=mock   # mock | gemini | openai | bedrock
RERANK_PROVIDER=none      # none | mock | bedrock
```

| Provider         | Chat | Embeddings | Notes                                                             |
| ---------------- | ---- | ---------- | ----------------------------------------------------------------- |
| `mock` (default) | ✅   | ✅         | Deterministic, offline, no keys. Used by tests and CI.            |
| `gemini`         | ✅   | ✅         | One `GEMINI_API_KEY` covers both. Strong Hindi/Hinglish.          |
| `grok` (xAI)     | ✅   | ❌         | OpenAI-compatible chat only; pair with Gemini/OpenAI embeddings.  |
| `openai`         | ✅   | ✅         | Any OpenAI-compatible base URL.                                   |
| `bedrock`        | stub | stub       | Interface reserved for the AWS sandbox; throws until implemented. |

The API fails safe: if a real provider is selected without a key, it logs a warning and falls back
to `mock` instead of breaking local dev. The mock is intentionally not clever — it proves the
grounding/citation plumbing, not answer quality.

**Why mock first:** no credentials are needed to run the repo, tests are reproducible, and the
Gemini/Grok/Bedrock adapters can be switched on with env changes alone. Set
`CHAT_PROVIDER=gemini` and `EMBEDDING_PROVIDER=gemini` with a key in `.env` when you have one.

Prompting is grounded by construction (`packages/ai/src/prompt.ts`): the model sees only labelled,
untrusted source chunks plus Fact Registry rows, must return JSON with per-segment chunk ids, and
the API drops any segment that cites an unknown id. No citation, no answer.

---

## API surface (v1)

| Method | Path                | Purpose                                                                                                        |
| ------ | ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/v1/health`        | Status, index version, dependency checks                                                                       |
| `POST` | `/v1/sessions`      | Site-key check, session token, widget config                                                                   |
| `POST` | `/v1/chat`          | SSE answer stream (`meta`, `status`, `token`, `segment`, `citations`, `followups`, `handoff`, `done`, `error`) |
| `GET`  | `/v1/search`        | Official-page results for the search-only fallback                                                             |
| `GET`  | `/v1/suggestions`   | Up to 8 suggested questions by language and prefix                                                             |
| `GET`  | `/v1/journeys`      | Guided finder/comparison steps (`/v1/journeys/{id}` for one)                                                   |
| `GET`  | `/v1/widget/config` | Versioned widget configuration                                                                                 |
| `POST` | `/v1/feedback`      | Thumbs up/down with optional reason                                                                            |

Non-streaming clients can send `POST /v1/chat` without `Accept: text/event-stream` and receive the
same payload as one JSON object. Errors always use the standard shape:

```json
{ "error": "Human-readable message", "code": "BAD_REQUEST", "fields": {}, "requestId": "…" }
```

---

## Guardrails in this build

Implemented now, in `packages/guard` and the answer pipeline:

- **PII scrubbing before storage** — Luhn-valid cards, Verhoeff-valid Aadhaar, PAN, contextual
  OTP/PIN/CVV/password, labelled account numbers, email and Indian mobile numbers. Findings log a
  kind and length, never the value.
- **Prompt-injection refusal** — instruction-override, system-prompt extraction, roleplay and
  encoded-blob heuristics refuse before retrieval or generation.
- **Intent routing** — account actions (`SECURE_ACTION`) and human help become official-channel
  handoffs; advice requests are refused with a general-information framing.
- **Citation requirement** — every surfaced segment must cite a known chunk; otherwise the answer
  becomes `cannot_find` with closest official pages.
- **Allowlisted links** — output checks flag non-AU hosts, guarantees and advice phrasing.

Planned next: entailment/numeric verification against the Fact Registry, crawl-time allowlisting,
two-key admin approval, and the full eval harness.

---

## Scripts

| Command                       | What it does                                      |
| ----------------------------- | ------------------------------------------------- |
| `pnpm dev`                    | Run all dev tasks through Turborepo               |
| `pnpm dev:api`                | Fastify API with watch                            |
| `pnpm dev:widget`             | Vite widget demo on 5173                          |
| `pnpm dev:admin`              | Vite trust console on 5174                        |
| `pnpm dev:worker`             | Worker skeleton with DB/Redis heartbeat           |
| `pnpm build`                  | Build widget + admin bundles                      |
| `pnpm typecheck`              | TypeScript across every workspace package         |
| `pnpm test`                   | Vitest: contracts, AI mock, guard, eval, API      |
| `pnpm bench`                  | Load the Sahaj-Bench smoke set and print a report |
| `pnpm deck`                   | Rebuild the idea-phase PPTX (run `cd deck && npm install` once) |
| `pnpm db:up` / `db:down`      | Compose Postgres (pgvector) + Redis               |
| `pnpm db:migrate` / `db:seed` | Apply SQL migrations / dev seed                   |

Local runtime: **Node 22**, **pnpm 9.15**, **Postgres 16 + pgvector**, **Redis 7**.

---

## Idea-phase deck

The 10-slide AUreka deck is generated from source, not hand-edited:

```bash
cd deck
npm install
npm run build     # writes deck/sahaj-idea-deck.pptx
```

Every layer — including the architecture diagram — is native, editable PowerPoint geometry. Copy
comes from `.context/`; illustrative values are labelled on the slide. The build has no network
dependency and no reference to the running app.

`python scripts/check_encoding.py` (from `deck/`) verifies that non-ASCII copy survived the OOXML
round-trip and that every Devanagari run is explicitly assigned a Devanagari-capable font.

---

## Phase map

- **Phase 1 — runnable slice (this commit):** contracts, API, widget, admin shell, guard, mock AI,
  schema, migrations, seed, tests.
- **Phase 2 — trust core:** crawler + allowlist, chunking, FTS + pgvector + RRF, Fact Registry,
  verifier, index versioning and atomic swap.
- **Phase 3 — proof:** Sahaj-Bench dataset and runner, citation/numeric/refusal metrics, latency
  budget, adversarial suite.
- **Phase 4 — surfaces & ops:** streaming polish, voice input, journeys, admin workflows, audit,
  rate limits, observability.
- **Phase 5 — freeze:** demo script, recorded fallback, submission.

Detailed product, architecture, contract and security context lives in [`.context/`](./.context).
Start with [`.context/build-plan.md`](./.context/build-plan.md) and
[`.context/two-person-plan.md`](./.context/two-person-plan.md).

---

## Safety and content policy

- Only public `au.bank.in` content is indexed; no PII, no credentials, no internal systems.
- Sahaj does not authenticate users, read balances, move money, or accept card/OTP data.
- Answers are general information, cited, and explicitly not financial advice.
- Content is treated as untrusted data: pages and user messages can never change system behaviour.

If a question needs an account action, Sahaj hands off to the official AU channel instead of
guessing.
