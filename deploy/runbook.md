# Sahaj operations runbook

The production-shaped stack is one Docker Compose host, not a multi-region deployment. This runbook
covers the operations this repository actually implements; anything else is marked as a limit.

```bash
pnpm prod:env     # once: generates .env.production, never commits secrets
pnpm prod:up      # build + start postgres, redis, 2 API replicas, worker, gateway
pnpm prod:logs    # follow all logs
pnpm prod:down    # stop, keep the database volume
pnpm prod:reset   # stop and delete the database volume (destructive)
```

Public surface: `http://localhost:${PUBLIC_PORT:-8080}` (`/`, `/console/`, `/v1/`, `/sahaj-widget.js`).

## API replica down

The API service runs **two replicas by default** and nginx resolves the `api` service name through
Docker DNS (`resolver 127.0.0.11`). A replica can leave and rejoin without rebuilding the gateway.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps api
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=200 api
curl -fsS http://localhost:8080/v1/health
```

Scale for a drill (nginx picks up new addresses within `valid=10s`):

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --scale api=3
```

A one-shot `migrate` service runs `scripts/migrate.mjs` and the idempotent `scripts/seed.mjs`
before the API replicas and worker start (`depends_on: condition: service_completed_successfully`).
The migration runner takes a Postgres advisory lock, so concurrent manual runs serialize as well.
The API image's HTTP readiness healthcheck is disabled on the one-shot `migrate` service and the
`worker` (which shares the image but serves no HTTP port); crash/exit for API/worker is covered by
the restart policy.
The API holds a small per-process Postgres pool; use PgBouncer (`docker-compose.yml`) when running
many replicas against one database.

## Error rate

`SahajApiErrorRateHigh` fires when unhandled errors exceed 2% of requests for 10 minutes.

1. `curl -fsS http://localhost:8080/v1/health` — check `deps.db`, `deps.redis`, `deps.llm`.
2. Check provider logs for 429/503/timeouts. The answer pipeline retries, then degrades to
   `search_only` with ranked official pages rather than inventing an answer.
3. Confirm `/v1/metrics` still reports `sahaj_errors_total`; if the process restarted, counters reset.
4. If a bad deployment is the cause, roll back the image and keep the database volume.

## Latency

`SahajApiP95LatencyHigh` fires above 5 s for 10 minutes. The committed load evidence is mock-provider;
live Gemini latency depends on the provider. Check `sahaj_answer_latency_ms{quantile="0.95"}` and
provider status. `GEMINI_THINKING_BUDGET=0` is the pinned chat default because thinking materially
delays the first token.

## Search-only

`SahajSearchOnlySpike` fires when more than 20% of turns degrade to ranked pages without generated
prose. This is the designed degradation path for provider failure or a failed verifier. Check the
provider, then `/v1/health`; do not disable the verifier to force answers through.

## Cost

`SahajDailyCostHigh` fires when estimated provider spend exceeds USD 25 over 24 hours. The threshold
is a demo budget, not a contract. Cost per turn is recorded from configured prices; check the admin
Insights tab or `/v1/admin/metrics` for `costUsd`. Set provider quotas outside this repository.

## Stale content

`SahajStaleContent` fires when the active index version has standing Content Health findings:
`not_in_sitemap`, `old_lastmod`, `content_conflict` or `past_effective_date`. Review them in the
admin console (Content Health) or `GET /v1/admin/crawl/runs`. Findings are scoped to the served index
version, so a rollback shows the register for the version actually being served.

## Crawl overdue

`SahajCrawlOverdue` fires when the last successful live crawl is more than 36 hours old. The worker
schedules a live crawl every `CRAWL_REFRESH_HOURS` (default 24) with an advisory lock; a failed
scheduled attempt anchors the window to avoid a retry storm.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=200 worker
```

On this repository's network, AU's sitemap returns 403/429 to automated requests and the organiser
has not granted crawl permission. A fresh demo stack will therefore record a failed scheduled crawl
and show an honest failure, not fabricated pages. Use the curated snapshot or an approved export
(`POST /v1/admin/crawl/import`) until permission exists. `CRAWL_SCHEDULE=off` disables the timer.

## Index rollback

`POST /v1/admin/index/rollback` flips the active pointer in one transaction; the previous generation
stays queryable. Use the admin console's rollback control or:

```bash
curl -X POST http://localhost:8080/v1/admin/index/rollback \
  -H "x-admin-token: $ADMIN_TOKEN"
```

The request is fast; it does not re-embed or re-crawl.

## Backup and restore

Local Postgres:

```bash
pnpm db:backup                                   # backups/sahaj-<timestamp>.dump
pnpm db:restore -- --file backups/<file>.dump --target-db sahaj_restore_drill
pnpm db:drill                                    # dump -> scratch restore -> counts verified -> drop
```

Production Compose (the database port is not published):

```bash
pnpm prod:backup
pnpm prod:drill
```

Both paths use `pg_dump --format=custom` and `pg_restore --exit-on-error`, restore into a scratch
database, compare row counts for the core tables plus the active index version, latest migration and
pgvector extension version, then drop the scratch database. The drill writes
`benchmarks/ops/restore-drill.json` with measured dump/restore/total timings. That report is a real
measurement, not an estimate; the committed report is the latest Compose-backed drill. Backups are
gitignored and must be copied off-host for real disaster recovery. There is no cross-region replica.

## Metrics and alerts

`GET /v1/metrics` is Prometheus text. In production it requires `Authorization: Bearer $METRICS_TOKEN`;
without `METRICS_TOKEN` the route returns 404. `GET /v1/admin/metrics` is admin-token protected and
returns the JSON snapshot.

The process metrics are per replica, so scrape every API replica. `deploy/prometheus.yml` uses Docker
DNS service discovery for `api:8080`; run Prometheus on the `sahaj-prod_internal` network and mount
`deploy/alerts.yml` plus a one-line `deploy/metrics-token` file (gitignored). Validate rules with:

```bash
docker run --rm --entrypoint promtool -v "$PWD/deploy:/cfg:ro" prom/prometheus:v2.55.1 check rules /cfg/alerts.yml
docker run --rm --entrypoint promtool -v "$PWD/deploy:/cfg:ro" prom/prometheus:v2.55.1 check config /cfg/prometheus.yml
```

Alert rules exist for replica down, error rate, p95 latency, search-only spike, daily cost, stale
content, crawl overdue and no successful crawl in 24 hours. **There is no Alertmanager or pager in
this repository**; wire routes to an on-call channel before claiming production monitoring.

## Honest limits

- One host, one Postgres primary, one Redis, no multi-AZ or cross-region failover. The load evidence
  is mock-provider; the live Gemini check was 5 concurrent turns (5/5, p95 7.5 s).
- The AWS/Bedrock adapters are interface stubs and are not deployed. The provided sandbox is not used
  by this build; there is no CloudFront/WAF/ECS/Secrets Manager deployment here.
- No guardrail stack is jailbreak-proof. The guard, verifier and refusal paths reduce risk; they do
  not make prompt injection impossible.
- No human-evaluation numbers are claimed until real raters complete the packet (see
  `benchmarks/human-eval/README.md`).
