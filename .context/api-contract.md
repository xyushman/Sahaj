# API Contract — Sahaj v1

Base: `https://api.<domain>/v1` · JSON · UTC ISO-8601 · request-id header `x-request-id` echoed on every response.
**Versioning:** URL major (`/v1`), additive changes only within a major; breaking → `/v2` served in parallel for ≥ 1 release. Widget pins `apiVersion` via config; **rollback** = republish earlier `config_version` or flip `active_index_version` (admin endpoints below).

## Auth
| Surface | Mechanism |
|---------|-----------|
| Public widget | `x-sahaj-key: <site_key>` + `Origin` must be in `allowed_origins` (CORS strict) + WAF + rate limits. Short-lived `session_token` returned by `POST /sessions` |
| Admin | OIDC JWT (Cognito); roles `admin` > `content_editor` > `analyst`. Deny by default |

## Error shape (all endpoints)
```json
{ "error": "Human readable", "code": "RATE_LIMITED", "fields": { "message": "too long" }, "requestId": "…" }
```
Codes: `BAD_REQUEST 400`, `UNAUTHENTICATED 401`, `FORBIDDEN 403`, `NOT_FOUND 404`, `RATE_LIMITED 429`, `UPSTREAM_UNAVAILABLE 503` (LLM down → widget switches to search-only), `INTERNAL 500`.

## Public API

### `POST /v1/sessions`
Req `{ "lang": "auto|en|hi", "pageUrl": "https://…", "consent": {"analytics": true} }`
Res `201 { "sessionId": "uuid", "token": "jwt", "expiresIn": 1800, "config": <WidgetConfig> }`

### `POST /v1/chat`  (SSE: `Accept: text/event-stream`)
Req
```json
{ "sessionId":"uuid", "message":"fd pe interest kitna milega senior citizen ko", "inputMode":"text|voice",
  "journey": null, "clientContext": {"pageUrl":"…", "locale":"hi-IN"} }
```
SSE events (in order):
| event | data |
|-------|------|
| `meta` | `{ "messageId","lang":"hinglish","intent":"INFO","indexVersion":42 }` |
| `status` | `{ "stage":"retrieving|verifying" }` (optional, drives UI skeleton) |
| `token` | `{ "text":"…" }` streamed **only after** verification of the segment (segment-level streaming) |
| `segment` | `{ "id":"s1","text":"…","citations":["c1","c2"] }` |
| `citations` | `[{ "id":"c1","title":"…","url":"https://…#anchor","snippet":"…","lastVerified":"2026-12-12T02:14:00Z","pageType":"html|pdf" }]` |
| `followups` | `["…","…"]` |
| `handoff` | `{ "kind":"secure_channel|human|official_page","label":"…","url":"…","reason":"…" }` |
| `done` | `{ "verdict":"answered|cannot_find|handoff|refused","confidence":0.0-1.0,"disclaimer":"general_info|none","latencyMs":1820 }` |
| `error` | error shape above |

Non-stream fallback: `POST /v1/chat?stream=false` → same payload as one JSON `{meta, segments, citations, followups, handoff, done}`.

### `GET /v1/search?q=&lang=&limit=5`  (search-only / degraded mode and search-bar experience)
Res `{ "results":[{ "title","url","snippet","score" }], "indexVersion":42 }`

### `GET /v1/suggestions?prefix=&lang=` → `{ "items":["…"] }`  (≤ 8, cached)
### `GET /v1/journeys` / `GET /v1/journeys/{id}` → journey definitions (steps, options)
### `POST /v1/journeys/{id}/run` → `{ "answers": {"q1":"opt2",…} }` → same shape as chat result (comparison table with receipts)
### `POST /v1/feedback` → `{ "messageId","rating":1|-1,"reason":"wrong|outdated|unclear|other","comment":"" }` → `204`
### `GET /v1/widget/config` (CDN-cached) → `WidgetConfig`
### `GET /v1/health` → `{ "status":"ok","indexVersion":42,"deps":{"db":"ok","redis":"ok","llm":"ok"} }`

### WidgetConfig
```json
{ "version": 7, "apiVersion":"v1", "brand":{"primary":"#6B2C91","logo":"…","name":"Sahaj"},
  "placement":{"position":"bottom-right","offset":{"x":20,"y":20},"launcher":"bubble|bar"},
  "languages":["en","hi","hinglish"], "voice":{"input":true,"output":false},
  "suggestedQuestions":{"en":["…"],"hi":["…"]}, "journeys":["find-savings-account"],
  "disclaimers":{"general_info":"…"}, "flags":{"searchOnlyFallback":true} }
```

## Admin API (all require JWT)
| Method & path | Role | Purpose |
|---------------|------|---------|
| `POST /v1/admin/crawl/runs` `{ "mode":"incremental|full","urls":[…]? }` → `202 {runId}` | admin, content_editor | On-demand refresh |
| `GET /v1/admin/crawl/runs?limit=` / `GET /v1/admin/crawl/runs/{id}` | all | Status, counts, failures, last success |
| `GET /v1/admin/crawl/runs/{id}/jobs?status=failed` | all | Failure drill-down |
| `POST /v1/admin/crawl/runs/{id}/retry-failed` | admin | Requeue failures |
| `GET/POST/DELETE /v1/admin/url-rules` | admin | Exclusions / allow-list |
| `GET /v1/admin/pages?status=stale|duplicate&q=` / `GET /v1/admin/pages/{id}` | all | Content inventory & versions |
| `GET /v1/admin/conflicts?status=open` / `PATCH /v1/admin/conflicts/{id}` `{status,note}` | all / editor | Content Health (D3) |
| `GET /v1/admin/gaps?lang=&from=` | all | Unanswered questions report |
| `GET /v1/admin/index` / `POST /v1/admin/index/rollback` `{ "toVersion":41 }` | all / admin | Blue-green pointer |
| `GET /v1/admin/config/versions` / `POST …/config/versions` (draft) / `POST …/{id}/publish` / `POST …/{id}/rollback` | editor / admin | Controlled config updates |
| `GET /v1/admin/site-keys` / `POST` / `POST …/{id}/rotate` | admin | Keys & origins |
| `GET /v1/admin/analytics/summary?from=&to=` | all | Volume, latency, cost/interaction, verdict mix, per-language quality |
| `POST /v1/admin/eval/runs` / `GET /v1/admin/eval/runs/{id}` | admin | Trigger/see benchmark |
| `GET /v1/admin/audit?entity=&actor=` | admin | Audit trail |

## Contract tests
- OpenAPI 3.1 spec is generated from Zod (`zod-to-openapi`) → published at `/v1/docs`.
- CI runs Schemathesis against staging; widget has a mocked-API Storybook using the same Zod types (`packages/types`).

### Crawled Fact Registry review

- `GET /v1/admin/facts?status=needs_review&limit=50` lists candidates in the active version with a source URL, evidence, and effective dates.
- `PATCH /v1/admin/facts/{id}` takes `{status: "ok" | "rejected", note}`. An individual approval is blocked while a conflict is open.
- `GET /v1/admin/conflicts` defaults to open and acknowledged conflicts in the active version. A conflict includes its candidate facts.
- `PATCH /v1/admin/conflicts/{id}` takes `{status: "acknowledged" | "false_positive", note}` or `{status: "resolved", note, acceptedFactId}`. A resolution publishes the selected value and rejects contradictory candidates.
