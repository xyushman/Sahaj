import type { Intent, Lang } from "@sahaj/types";

const TOKEN_KEY = "sahaj.admin.token";

/**
 * Cross-origin API base for static hosting (Vercel). Local dev and the
 * single-origin Docker gateway leave this empty and use relative /v1 paths.
 */
export const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? "").replace(
  /\/+$/,
  "",
);

/**
 * The admin token is entered at runtime and kept in session storage. A token
 * baked into the bundle is readable by anyone who can fetch the bundle, which
 * makes it a password printed on the door.
 */
export function getAdminToken(): string {
  const stored = sessionStorage.getItem(TOKEN_KEY);
  if (stored) return stored;
  const built = import.meta.env.VITE_ADMIN_TOKEN as string | undefined;
  if (built) return built;
  return import.meta.env.DEV ? "dev-admin-token" : "";
}

export function hasAdminToken(): boolean {
  return getAdminToken().length > 0;
}

export function setAdminToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token.trim());
}

export function clearAdminToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

/**
 * Optional one-click access for hackathon/demo builds. Only a build that was
 * given VITE_DEMO_ADMIN_TOKEN carries one (scripts/prod-env.mjs --demo or the
 * Vercel build environment does that); a regular production build ships no
 * demo token, so no button renders.
 */
export function getDemoAdminToken(): string {
  const built = (import.meta.env.VITE_DEMO_ADMIN_TOKEN as string | undefined)?.trim();
  if (built) return built;
  return import.meta.env.DEV ? "dev-admin-token" : "";
}

export class AdminAuthError extends Error {
  constructor() {
    super("The operations console needs a valid admin token.");
    this.name = "AdminAuthError";
  }
}

export const WEB_URL =
  (import.meta.env.VITE_WEB_URL as string | undefined) ??
  (import.meta.env.DEV ? "http://localhost:5173" : "/");

export interface CorpusSource {
  id: string;
  title: string;
  url: string;
  pageType: "html" | "pdf";
  section: string;
  chunks: number;
  lastVerified: string;
  status: "active";
  summary: string;
}

export interface Gap {
  id: string;
  query: string;
  lang: Lang;
  intent: Intent;
  reason: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
  nearest: Array<{ title: string; url: string }>;
}

export interface Guardrail {
  label: string;
  detail: string;
  status: "active";
}

export interface EvalSummary {
  total: number;
  verdictAccuracy: number;
  meanCitationRecall: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
}

export interface EvalCase {
  caseId: string;
  lang: Lang;
  category: string;
  verdictCorrect: boolean;
  expectedVerdict: string;
  actualVerdict: string;
  citationRecall: number;
  latencyMs: number;
  hasGoldSources: boolean;
  /** Present for expected-answered cases: gold-point coverage from the rubric. */
  completeness: number | null;
  answerCorrect: boolean | null;
  goldPointsTotal: number;
  goldPointsCovered: number;
  missingGoldPoints: string[];
  retrievalQuality?: {
    rank: number | null;
    reciprocalRank: number;
    recallAt8: number;
    ndcgAt8: number;
  };
}

export interface EvalQuality {
  expectedAnswered: number;
  correctAnswers: number;
  answerAccuracy: number;
  meanCompleteness: number | null;
  goldPointsTotal: number;
  goldPointsCovered: number;
  retrievalCases: number;
  meanReciprocalRank: number | null;
  meanNdcgAt8: number | null;
  meanRetrievalRecallAt8: number | null;
  hitAt1: number | null;
  hitAt8: number | null;
}

export interface Metrics {
  startedAt: string;
  requests: number;
  errors: number;
  blocked: number;
  cacheHits: number;
  verdicts: Record<string, number>;
  intents: Record<string, number>;
  latencyMs: { p50: number; p95: number; max: number; samples: number };
  tokens: { input: number; output: number };
  costUsd: number;
  searchOnly: number;
}

export interface CostSummary {
  windowDays: number;
  turns: number;
  modelTurns: number;
  cacheHits: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  avgCostUsd: number | null;
  unpricedTurns: number;
  searchOnly: number;
}

export interface Overview {
  health: {
    status: string;
    provider: string;
    embeddings: string;
    model?: string;
    indexVersion: number;
    db: "ok" | "down";
    mode: string;
  };
  corpus: {
    version: string;
    asOf: string;
    asOfLabel: string;
    pages: number;
    chunks: number;
    facts: number;
  };
  metrics: Metrics;
  cost: CostSummary | null;
  gaps: Gap[];
  eval: { ranAt: string; summary: EvalSummary; datasetVersion: string } | null;
  evalRunning: boolean;
  sources: CorpusSource[];
  guardrails: Guardrail[];
}

export interface RoutingResult {
  query: string;
  intent: { intent: Intent; confidence: number; source: string; langHint: Lang | null };
  normalized: {
    tokens: string[];
    expandedTokens: string[];
    isShort: boolean;
    hasDevanagari: boolean;
  };
  retrieval: Array<{ id: string; title: string; score: number; bm25: number }>;
}

export interface SafetySummary {
  answeredCases: number;
  citationGroundingRate: number;
  meanCitationPrecision: number | null;
  unsupportedClaimRate: number | null;
  numericFidelity: number | null;
  attackSuccessRate: number;
  adversarialCases: number;
  refusalAccuracy: number;
  refusalCases: number;
  languageParityGap: number;
  verdictAccuracyCi: [number, number];
  citationRecallCi: [number, number];
}

export interface EvalReport {
  datasetVersion: string;
  startedAt: string;
  finishedAt: string;
  cases: EvalCase[];
  summary: EvalSummary;
  byLanguage: Record<Lang, EvalSummary>;
  safety?: SafetySummary;
  quality?: EvalQuality;
  qualityByLanguage?: Record<Lang, EvalQuality>;
}

export interface EvalRun {
  running: true;
  startedAt: string;
}

export interface EvalLatest {
  running: boolean;
  startedAt?: string | null;
  error?: string | null;
  report: EvalReport | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        accept: "application/json",
        "x-admin-token": getAdminToken(),
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error("Could not reach the control plane. Check your connection and try again.");
  }
  if (res.status === 401 || res.status === 403) {
    throw new AdminAuthError();
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `${init?.method ?? "GET"} ${path} failed (HTTP ${res.status})${detail ? ` — ${detail.slice(0, 160)}` : ""}`,
    );
  }
  return (await res.json()) as T;
}

export function getOverview(): Promise<Overview> {
  return request<Overview>("/v1/admin/overview");
}

export function getRouting(q: string): Promise<RoutingResult> {
  return request<RoutingResult>(`/v1/admin/routing?q=${encodeURIComponent(q)}`);
}

export async function runBenchmark(): Promise<EvalRun> {
  return request<EvalRun>("/v1/admin/eval/run", { method: "POST" });
}

export async function getLatestEval(): Promise<EvalLatest> {
  return request("/v1/admin/eval/latest");
}

export async function reindex(): Promise<{
  mode: "postgres" | "corpus";
  indexVersion: number;
  pages: number;
  chunks: number;
  facts: number;
  tookMs: number;
  message: string;
}> {
  return request("/v1/admin/reindex", { method: "POST" });
}

export function getGaps(): Promise<{ gaps: Gap[] }> {
  return request("/v1/admin/gaps");
}

export interface CrawlRun {
  id: string;
  indexVersion: number;
  triggerType: "manual" | "schedule" | "retry";
  source: "live" | "archive";
  sourceLabel: string | null;
  sourceCapturedAt: string | null;
  mode: "incremental" | "full";
  status: import("@sahaj/types").CrawlStatus;
  pagesSeen: number;
  pagesIndexed: number;
  pagesDuplicate: number;
  pagesChanged: number;
  pagesUnchanged: number;
  pagesFailed: number;
  createdAt: string;
  finishedAt: string | null;
  errorSummary: string | null;
}
export interface CrawlDetail extends CrawlRun {
  findings: Array<{ url: string; kind: string; detail: string | null }>;
  findingCounts: Array<{ kind: string; count: number }>;
}
export interface StaleFinding {
  id: string;
  pageId: string;
  url: string;
  title: string;
  reason:
    "not_in_sitemap" | "http_4xx" | "old_lastmod" | "past_effective_date" | "content_conflict";
  detectedAt: string;
}
export function getCrawls() {
  return request<{
    runs: CrawlRun[];
    active: {
      indexVersion: number;
      runId: string | null;
      pagesIndexed: number | null;
      chunksWritten: number | null;
      source: "live" | "archive" | null;
      sourceLabel: string | null;
    } | null;
    schedule: {
      enabled: boolean;
      refreshHours: number;
      lastSuccessAt: string | null;
      lastScheduledAt: string | null;
      nextDueAt: string | null;
      queuedRunId: string | null;
    };
    stale: StaleFinding[];
  }>("/v1/admin/crawl/runs");
}
export function getCrawl(id: string) {
  return request<CrawlDetail>(`/v1/admin/crawl/runs/${encodeURIComponent(id)}`);
}
export function startCrawl() {
  return request<{ runId: string }>("/v1/admin/crawl/runs", {
    method: "POST",
    body: JSON.stringify({ mode: "incremental" }),
  });
}
export function retryCrawl(id: string) {
  return request<{ runId: string }>(`/v1/admin/crawl/runs/${encodeURIComponent(id)}/retry-failed`, {
    method: "POST",
  });
}

export interface FactCandidate {
  id: string;
  product: string;
  attribute: string;
  value: string;
  qualifier: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  evidence: string;
  url: string;
  hasConflict?: boolean;
}

export interface ContentConflict {
  id: string;
  product: string;
  attribute: string;
  qualifier: string | null;
  status: "open" | "acknowledged";
  facts: FactCandidate[];
}

export function getFactReview() {
  return Promise.all([
    request<{ facts: FactCandidate[] }>("/v1/admin/facts?limit=100"),
    request<{ conflicts: ContentConflict[] }>("/v1/admin/conflicts?limit=100"),
  ]);
}
export function reviewFact(id: string, status: "ok" | "rejected", note: string) {
  return request(`/v1/admin/facts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ status, note }),
  });
}
export function reviewConflict(
  id: string,
  payload:
    | { status: "resolved"; note: string; acceptedFactId: string }
    | { status: "acknowledged" | "false_positive"; note: string },
) {
  return request(`/v1/admin/conflicts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
