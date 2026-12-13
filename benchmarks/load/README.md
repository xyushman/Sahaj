# Load evidence

Two runs against the real SSE endpoint, `POST /v1/chat`, on 13 December 2026.
They measure a **single API process** on a development machine, with the
deterministic `mock` chat provider, embeddings served locally, Postgres and
Redis in Docker. They do not measure a hosted LLM. Provider latency dominates a
real deployment; this number is the cost of retrieval, verification, persistence
and streaming around it.

## Machine and target

|             |                                                                                        |
| ----------- | -------------------------------------------------------------------------------------- |
| Device      | 13th Gen Intel Core i7-13650HX, 14 cores / 20 threads, 24 GB RAM                       |
| API         | one `tsx src/index.ts` process, Node 22.14                                             |
| Retrieval   | Postgres 16 + pgvector, active index v3 (19 pages, 49 chunks, 38 facts)                |
| Rate limits | disabled for the run (`RATE_LIMIT_ENABLED=false`) to measure capacity, not the limiter |
| Cache       | disabled (`ANSWER_CACHE_ENABLED=false`) so every turn runs the pipeline                |
| Stream      | real SSE, `Accept: text/event-stream`, one session per virtual user                    |

Harness: `node scripts/load.mjs`. It opens each turn the way the widget does,
reads the event stream to the `done` event, and reports first-event and
completion latency. Runs are written to `benchmarks/load/*.json`.

## 500 virtual users, one turn each, no ramp

`node scripts/load.mjs --vus 500 --turns 1 --ramp 0 --out benchmarks/load/2026-12-13-burst-500.json`

| Metric                      | Value                      |
| --------------------------- | -------------------------- |
| Requests                    | 500                        |
| Errors                      | 0 (0.00%)                  |
| Throughput                  | 285.4 turns/s              |
| First event p50 / p95 / p99 | 665 ms / 968 ms / 1,019 ms |
| Completion p50 / p95 / p99  | 665 ms / 968 ms / 1,019 ms |
| Verdicts                    | 417 answered, 83 handoff   |

Every request was in flight before any completed, so this is the 500-concurrent
case. A queue at the process is the reason p95 approaches one second on a
pipeline that runs in single-digit milliseconds when idle.

## 500 virtual users, two turns each, 15 s ramp

`node scripts/load.mjs --vus 500 --turns 2 --ramp 15000 --out benchmarks/load/2026-12-13-single-node.json`

| Metric                      | Value                     |
| --------------------------- | ------------------------- |
| Requests                    | 1,000                     |
| Errors                      | 0 (0.00%)                 |
| Throughput                  | 65.6 turns/s              |
| First event p50 / p95 / p99 | 7 ms / 9 ms / 11 ms       |
| Completion p50 / p95 / p99  | 7 ms / 10 ms / 11 ms      |
| Verdicts                    | 834 answered, 166 handoff |

The ramp keeps each turn short; the rate is bounded by the harness's turn gap,
not by the server. Useful as a stability check, not as a peak number.

## Two API processes, 500 concurrent, no ramp

`node scripts/load.mjs --vus 500 --turns 1 --ramp 0 --base http://localhost:8081,http://localhost:8082 --out benchmarks/load/2026-12-13-two-nodes-burst-500.json`

| Metric            | One process   | Two processes |
| ----------------- | ------------- | ------------- |
| Requests / errors | 500 / 0       | 500 / 0       |
| Throughput        | 285.4 turns/s | 326.6 turns/s |
| First event p50   | 665 ms        | 373 ms        |
| First event p95   | 968 ms        | 862 ms        |
| First event p99   | 1,019 ms      | 881 ms        |

Both processes read the same `index_state` pointer, write sessions and turns to
the same Postgres, and share Redis. No request failed on either node.

The gain is real but sublinear: p50 roughly halved, throughput up ~14%, not 2×.
Each API process opens at most **8 Postgres connections** (`db.ts`), so 500
concurrent turns saturate the shared pool before CPU does. The next step for
this shape is a pooler (PgBouncer) or a higher per-process pool, followed by a
multi-node run with the same harness. That is a measured finding, not an
architectural claim.

## Rate limiter, verified separately

Against the default instance with limits on (`15` per session per minute,
`60` per IP per minute), 20 sequential turns from one session produced
**15 × 200 and 5 × 429**, with `rl:session:*` and `rl:ip:*` keys present in
Redis. The limiter is shared across instances through Redis, with an in-process
fallback when Redis is down.

## What this does and does not prove

Proven:

- The Postgres path runs end to end: hybrid FTS + pgvector retrieval, typed
  facts read from the `facts` table, corpus-stable citation ids, persistence of
  sessions and turns.
- One process holds 500 concurrent SSE turns with zero failed requests.
- The rate limiter enforces a shared budget across sessions and IPs.

Not proven:

- A real model provider's latency or cost. This run is `mock`.
- Horizontal scaling at production size. Two local processes were measured and shared state
  worked, but the gain was sublinear because both share an 8-connection pool per process. A pooler
  and a larger run are the next step.
- Sustained 100k sessions/day. At 500 concurrent and 285 turns/s the burst number suggests
  headroom, but a 24-hour soak has not been run.
- Token-level time to first token. The API streams after generation completes;
  first event and completion are therefore equal. Model TTFT needs a provider
  key and a different harness.

## Reproduce

```bash
pnpm db:up
pnpm db:migrate
pnpm db:seed
# with the API running and the index built:
curl -X POST http://localhost:8080/v1/admin/reindex -H "x-admin-token: dev-admin-token"
pnpm load --vus 500 --turns 1 --ramp 0
```
