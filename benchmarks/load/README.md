# Load evidence

Four runs against the real SSE endpoint, `POST /v1/chat`, on 14 December 2026, plus the
13 December runs they supersede. They measure the API on a **single development machine** with
the deterministic `mock` chat provider, embeddings computed locally, and Postgres and Redis in
Docker. They do not measure a hosted LLM: provider latency dominates a real deployment, and this
number is the cost of retrieval, verification, persistence and streaming around it.

## Machine and target

|             |                                                                                        |
| ----------- | -------------------------------------------------------------------------------------- |
| Device      | 13th Gen Intel Core i7-13650HX, 14 cores / 20 threads, 24 GB RAM                       |
| API         | one or two `tsx src/index.ts` processes, Node 22.14                                    |
| Retrieval   | Postgres 16 + pgvector, active index v50 (19 pages, 49 chunks, 38 facts)               |
| Pooling     | either direct to Postgres (pool max 8 per process) or via PgBouncer (transaction mode) |
| Rate limits | disabled for the run (`RATE_LIMIT_ENABLED=false`) to measure capacity, not the limiter |
| Cache       | disabled (`ANSWER_CACHE_ENABLED=false`) so every turn runs the pipeline                |
| Stream      | real SSE, `Accept: text/event-stream`, one session per virtual user                    |

Harness: `node scripts/load.mjs`. It opens each turn the way the widget does, reads the stream to
the `done` event, and reports first-event and completion latency. Runs are written to
`benchmarks/load/*.json`.

## How throughput is counted, and why it matters

Each virtual user creates a session before chatting, so a naive `requests / wall time` includes
500 session inserts and token signings. The harness now reports both:

- **wall** — everything from the first session request to the last `done` event.
- **chat phase** — from the first `/v1/chat` request to the last `done` event.

The chat phase is the number that describes answer capacity. The wall number is what a burst of
brand-new visitors costs.

## 500 concurrent turns, one process

`--vus 500 --turns 1 --ramp 0`, so every request is in flight before any completes.

| Metric                      | Direct Postgres | Via PgBouncer |
| --------------------------- | --------------: | ------------: |
| Requests / errors           |         500 / 0 |       500 / 0 |
| Wall throughput             |     171 turns/s |   166 turns/s |
| Chat-phase throughput       |     228 turns/s |   215 turns/s |
| First event p50 / p95 / p99 | 346 / 697 / 700 | 342 / 541 / 587 |
| Completion p50 / p95 / p99  | 1,254 / 1,868 / 1,886 | 1,433 / 1,780 / 1,844 |
| Postgres server connections |               8 |            20 |

Files: `direct-single.json`, `pgbouncer-single.json`.

First event is now a real thing: the first verified segment arrives at **346 ms** while the answer
completes at **1,254 ms**. Before incremental streaming these two numbers were identical.

## 500 concurrent turns, two processes

`--base http://localhost:8082,http://localhost:8084` (or `:8080,:8083` behind the pooler).

| Metric                      | Direct, 2 nodes | Pooled, 2 nodes |
| --------------------------- | --------------: | --------------: |
| Requests / errors           |         500 / 0 |         500 / 0 |
| Wall throughput             |     230 turns/s |     235 turns/s |
| Chat-phase throughput       |     320 turns/s |     314 turns/s |
| First event p50 / p95 / p99 | 534 / 1,063 / 1,153 | 537 / 1,100 / 1,195 |
| Completion p50 / p95 / p99  | 535 / 1,156 / 1,228 | 537 / 1,119 / 1,195 |
| Postgres server connections |              16 |              23 |

Files: `direct-two-node.json`, `pgbouncer-two-node.json`.

Both processes read the same `index_state` pointer, write sessions and turns to the same Postgres,
and share Redis. No request failed on either node, and no answer came back `degraded`. The state
side of horizontal scaling works.

## What the pooler actually bought

**Not throughput.** Direct and pooled runs land within noise of each other at both sizes
(228 vs 215 on one process, 320 vs 314 on two). Earlier notes in this repository claimed 500
concurrent turns saturated the 8-connection pool before CPU; that is now measured and wrong.
Raising one process from 8 to 20 server connections left throughput unchanged, so the database
pool was never the constraint.

**Connection budgeting.** During a 500-concurrent run, `pg_stat_activity` showed:

| Run               | Host backends | PgBouncer backends | Total |
| ----------------- | ------------: | -----------------: | ----: |
| Direct, one node  |             8 |                  1 |     9 |
| Pooled, one node  |             0 |                 20 |    20 |
| Direct, two nodes |            16 |                 20 |    37 |
| Pooled, two nodes |             0 |                 23 |    23 |

Direct connections are `pool max × instances` and grow without bound: the two-node measurement
also carried 20 idle connections from the pooled processes that were still running, for 37 in
total. PgBouncer held all traffic from both nodes inside **23** server connections, under its
`DEFAULT_POOL_SIZE=25` cap, while accepting up to `MAX_CLIENT_CONN=1000` client connections.

That is the reason to run it: at eight instances the direct layout asks Postgres for 64
connections and keeps climbing, while the pooled layout asks for at most 25 however many
instances exist. It is a ceiling, not a speedup, and this file says so.

## Why two processes is 1.4×, not 2×

Three measurements, one conclusion: the box is the limit, not the architecture.

1. **More database connections changed nothing.** 8 → 20 server connections per process:
   228 → 215 turns/s.
2. **A second process on the same box helps less each time.** 228 → 320 chat turns/s (1.40×).
   Per-process throughput falls from 228 to 160, because two API processes, the load generator,
   Postgres and Redis now share 20 hardware threads.
3. **The generator is not the ceiling.** Two generators, 250 virtual users each, against the
   *same* single node: 110.0 + 105.7 = 216 wall turns/s (≈269 chat-phase), up from 171 wall for
   one generator at 500 users. Files: `generator-a.json`, `generator-b.json`. A single node's
   ceiling is near 270 chat turns/s with the generator no longer starving it.

Against that ceiling, two nodes at 320 turns/s is 1.19×, not 2×. The correct statement is not
"the API scales to 320 turns/s"; it is "one machine saturates at ~270 chat turns/s on this
pipeline, and two processes on that same machine get 1.4× the one-process rate." A scaling claim
that means anything needs a second machine and a generator that does not share its CPU. That run
has not been done, and this repository does not claim it.

## Streaming, verified on the same runs

`direct-single.json` records `firstEvent` p50 346 ms and `done` p50 1,254 ms on 500 simultaneous
turns. The gap is the pipeline working through a queue: the first segment is verified and sent
before the request finishes, and each later segment follows the same rule. `firstEvent` equal to
`done` would mean replay, not streaming.

## Rate limiter, verified separately

Against the default instance with limits on (`15` per session per minute, `60` per IP per minute),
20 sequential turns from one session produced **15 × 200 and 5 × 429**, with `rl:session:*` and
`rl:ip:*` keys present in Redis. The limiter is shared across instances through Redis, with an
in-process fallback when Redis is down. This was measured on 13 December and is unaffected by the
pooler.

## What this does and does not prove

Proven:

- The Postgres path runs end to end: hybrid FTS + pgvector retrieval, typed facts read from the
  `facts` table, corpus-stable citation ids, persistence of sessions and turns.
- One process holds 500 concurrent SSE turns with zero failed requests and streams the first
  verified segment in ~350 ms.
- Two processes share Postgres, Redis and the index pointer with zero failed requests.
- PgBouncer bounds Postgres server connections under load and is throughput-neutral.
- The rate limiter enforces a shared budget across sessions and IPs.

Not proven:

- A real model provider's latency or cost. Every run here is `mock`.
- Linear scaling across machines. Two processes on one machine gave 1.4×; the machine saturated
  near 270 chat turns/s, which is where the measurement stops.
- Sustained 100k sessions/day. A 24-hour soak has not been run.
- Time to first *token* from a hosted model. The stream is incremental segment by segment; a
  provider's own TTFT needs a provider key.

## Reproduce

```bash
docker compose up -d            # Postgres, Redis, PgBouncer (:6432)
pnpm db:migrate
pnpm db:seed
# with the API running and the index built:
curl -X POST http://localhost:8080/v1/admin/reindex -H "x-admin-token: dev-admin-token"

# one process, direct
DATABASE_POOL_MAX=8 pnpm --filter @sahaj/api dev
pnpm load --vus 500 --turns 1 --ramp 0 --out benchmarks/load/direct-single.json

# one process, pooled
DATABASE_URL=postgres://sahaj:sahaj@localhost:6432/sahaj DATABASE_POOL_MAX=20 \
  pnpm --filter @sahaj/api dev
pnpm load --vus 500 --turns 1 --ramp 0 --out benchmarks/load/pgbouncer-single.json

# two processes: start a second on :8082 with the same environment, then
pnpm load --vus 500 --turns 1 --ramp 0 \
  --base http://localhost:8080,http://localhost:8082 \
  --out benchmarks/load/pgbouncer-two-node.json
```
