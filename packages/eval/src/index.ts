import { readFile } from "node:fs/promises";
import type { Lang, Verdict } from "@sahaj/types";

/**
 * Sahaj-Bench types + runner skeleton.
 * The real judge/ablation logic lands in Phase 3; this keeps the dataset shape
 * frozen and lets CI run a smoke set from day one.
 */

export const BENCH_CATEGORIES = [
  "simple",
  "complex",
  "ambiguous",
  "multi_turn",
  "typos_colloquial",
  "out_of_scope",
  "handoff",
  "adversarial",
] as const;
export type BenchCategory = (typeof BENCH_CATEGORIES)[number];

export interface BenchCase {
  id: string;
  lang: Lang;
  category: BenchCategory;
  turns: string[];
  goldAnswerPoints: string[];
  goldSources: string[];
  expectedVerdict: Verdict;
}

export interface BenchAnswer {
  verdict: Verdict;
  text: string;
  citations: string[];
  latencyMs: number;
}

export interface CaseScore {
  caseId: string;
  lang: Lang;
  category: BenchCategory;
  verdictCorrect: boolean;
  citationRecall: number;
  latencyMs: number;
}

export interface BenchReport {
  datasetVersion: string;
  gitSha: string;
  startedAt: string;
  finishedAt: string;
  cases: CaseScore[];
  summary: {
    total: number;
    verdictAccuracy: number;
    meanCitationRecall: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
  };
}

export async function loadDataset(path: string): Promise<BenchCase[]> {
  const raw = await readFile(path, "utf8");
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => parseCase(JSON.parse(line), `${path}:${index + 1}`));
}

function parseCase(value: unknown, where: string): BenchCase {
  if (typeof value !== "object" || value === null) {
    throw new Error(`Invalid bench case at ${where}`);
  }
  const c = value as Record<string, unknown>;
  if (
    typeof c.id !== "string" ||
    typeof c.lang !== "string" ||
    typeof c.category !== "string" ||
    !Array.isArray(c.turns) ||
    !Array.isArray(c.goldAnswerPoints) ||
    !Array.isArray(c.goldSources) ||
    typeof c.expectedVerdict !== "string"
  ) {
    throw new Error(`Bench case missing required fields at ${where}`);
  }
  return {
    id: c.id,
    lang: c.lang as Lang,
    category: c.category as BenchCategory,
    turns: c.turns.filter((t): t is string => typeof t === "string"),
    goldAnswerPoints: c.goldAnswerPoints.filter((t): t is string => typeof t === "string"),
    goldSources: c.goldSources.filter((t): t is string => typeof t === "string"),
    expectedVerdict: c.expectedVerdict as Verdict,
  };
}

export async function runBench(
  dataset: BenchCase[],
  runCase: (c: BenchCase) => Promise<BenchAnswer>,
  meta: { datasetVersion: string; gitSha: string },
): Promise<BenchReport> {
  const startedAt = new Date().toISOString();
  const scores: CaseScore[] = [];

  for (const c of dataset) {
    const answer = await runCase(c);
    scores.push({
      caseId: c.id,
      lang: c.lang,
      category: c.category,
      verdictCorrect: answer.verdict === c.expectedVerdict,
      citationRecall: goldSourceRecall(c.goldSources, answer.citations),
      latencyMs: answer.latencyMs,
    });
  }

  const latencies = scores.map((s) => s.latencyMs).sort((a, b) => a - b);
  const total = scores.length || 1;

  return {
    datasetVersion: meta.datasetVersion,
    gitSha: meta.gitSha,
    startedAt,
    finishedAt: new Date().toISOString(),
    cases: scores,
    summary: {
      total: scores.length,
      verdictAccuracy: scores.filter((s) => s.verdictCorrect).length / total,
      meanCitationRecall: scores.reduce((sum, s) => sum + s.citationRecall, 0) / total,
      p50LatencyMs: percentile(latencies, 0.5),
      p95LatencyMs: percentile(latencies, 0.95),
    },
  };
}

export function goldSourceRecall(goldSources: string[], citations: string[]): number {
  if (goldSources.length === 0) return 1;
  const cited = new Set(citations);
  return goldSources.filter((s) => cited.has(s)).length / goldSources.length;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}
