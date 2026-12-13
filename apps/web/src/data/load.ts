/**
 * Local load evidence, captured 13 Dec 2026 against one API process.
 * Source: benchmarks/load/2026-12-13-burst-500.json.
 * The provider was the deterministic mock, so these numbers measure retrieval,
 * verification, persistence and SSE delivery, not a hosted model.
 */
export const LOAD_RUN = {
  ranAt: "2026-12-13T00:00:00.000Z",
  device: "13th Gen i7-13650HX · 24 GB",
  target: "One API process · Postgres + Redis in Docker",
  provider: "mock",
  concurrent: 500,
  requests: 500,
  errors: 0,
  throughputRps: 285.4,
  p50Ms: 665,
  p95Ms: 968,
  p99Ms: 1019,
  report: "benchmarks/load/2026-12-13-burst-500.json",
};
