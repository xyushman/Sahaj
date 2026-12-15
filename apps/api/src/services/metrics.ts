import type { Verdict } from "@sahaj/types";

interface Snapshot {
  startedAt: string;
  requests: number;
  errors: number;
  blocked: number;
  cacheHits: number;
  verdicts: Record<string, number>;
  intents: Record<string, number>;
  retrievalSources: Record<string, number>;
  detachment: number;
  latencyMs: { p50: number; p95: number; max: number; samples: number };
  tokens: { input: number; output: number };
  costUsd: number;
  searchOnly: number;
}

const counters = {
  requests: 0,
  errors: 0,
  blocked: 0,
  cacheHits: 0,
  tokensIn: 0,
  tokensOut: 0,
  costUsd: 0,
  searchOnly: 0,
};

const verdicts = new Map<string, number>();
const intents = new Map<string, number>();
const retrievalSources = new Map<string, number>();
const latencies: number[] = [];
const LATENCY_LIMIT = 512;
const startedAt = new Date().toISOString();

export function recordRequest(): void {
  counters.requests += 1;
}

export function recordBlocked(): void {
  counters.blocked += 1;
}

export function recordError(): void {
  counters.errors += 1;
}

export function recordCacheHit(): void {
  counters.cacheHits += 1;
}

export function recordVerdict(verdict: Verdict): void {
  verdicts.set(verdict, (verdicts.get(verdict) ?? 0) + 1);
}

export function recordIntent(intent: string): void {
  intents.set(intent, (intents.get(intent) ?? 0) + 1);
}

export function recordRetrievalSource(source: string): void {
  retrievalSources.set(source, (retrievalSources.get(source) ?? 0) + 1);
}

export function recordLatency(ms: number): void {
  latencies.push(ms);
  if (latencies.length > LATENCY_LIMIT) latencies.shift();
}

export function recordTokens(input: number, output: number): void {
  counters.tokensIn += input;
  counters.tokensOut += output;
}

export function recordCost(usd: number | null): void {
  if (usd !== null && Number.isFinite(usd) && usd > 0) counters.costUsd += usd;
}

export function recordSearchOnly(): void {
  counters.searchOnly += 1;
}

export function metricsSnapshot(): Snapshot {
  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    startedAt,
    requests: counters.requests,
    errors: counters.errors,
    blocked: counters.blocked,
    cacheHits: counters.cacheHits,
    verdicts: Object.fromEntries(verdicts),
    intents: Object.fromEntries(intents),
    retrievalSources: Object.fromEntries(retrievalSources),
    detachment: counters.requests === 0 ? 0 : round(counters.errors / counters.requests),
    latencyMs: {
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      max: sorted[sorted.length - 1] ?? 0,
      samples: sorted.length,
    },
    tokens: { input: counters.tokensIn, output: counters.tokensOut },
    costUsd: round(counters.costUsd),
    searchOnly: counters.searchOnly,
  };
}

export function prometheusMetrics(): string {
  const snapshot = metricsSnapshot();
  const lines = [
    "# HELP sahaj_requests_total Chat requests handled.",
    "# TYPE sahaj_requests_total counter",
    `sahaj_requests_total ${snapshot.requests}`,
    "# HELP sahaj_errors_total Unhandled request errors.",
    "# TYPE sahaj_errors_total counter",
    `sahaj_errors_total ${snapshot.errors}`,
    "# HELP sahaj_blocked_total Requests blocked by guard or rate limit.",
    "# TYPE sahaj_blocked_total counter",
    `sahaj_blocked_total ${snapshot.blocked}`,
    "# HELP sahaj_cache_hits_total Answer-cache hits.",
    "# TYPE sahaj_cache_hits_total counter",
    `sahaj_cache_hits_total ${snapshot.cacheHits}`,
    "# HELP sahaj_answer_latency_ms Answer latency in milliseconds.",
    "# TYPE sahaj_answer_latency_ms summary",
    `sahaj_answer_latency_ms{quantile="0.5"} ${snapshot.latencyMs.p50}`,
    `sahaj_answer_latency_ms{quantile="0.95"} ${snapshot.latencyMs.p95}`,
    `sahaj_answer_latency_ms_max ${snapshot.latencyMs.max}`,
    "# HELP sahaj_tokens_total Estimated model tokens.",
    "# TYPE sahaj_tokens_total counter",
    `sahaj_tokens_total{direction="input"} ${snapshot.tokens.input}`,
    `sahaj_tokens_total{direction="output"} ${snapshot.tokens.output}`,
    "# HELP sahaj_cost_usd_total Model cost in USD, at configured prices.",
    "# TYPE sahaj_cost_usd_total counter",
    `sahaj_cost_usd_total ${snapshot.costUsd}`,
    "# HELP sahaj_search_only_total Turns served as ranked pages without the model.",
    "# TYPE sahaj_search_only_total counter",
    `sahaj_search_only_total ${snapshot.searchOnly}`,
  ];
  for (const [verdict, count] of Object.entries(snapshot.verdicts)) {
    lines.push(`sahaj_verdict_total{verdict="${verdict}"} ${count}`);
  }
  for (const [source, count] of Object.entries(snapshot.retrievalSources)) {
    lines.push(`sahaj_retrieval_total{source="${source}"} ${count}`);
  }
  return `${lines.join("\n")}\n`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
