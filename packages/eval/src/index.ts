import { readFile } from "node:fs/promises";
import { LANGS, VERDICTS, type Lang, type Verdict } from "@sahaj/types";

export const BENCH_VERSION = "sahaj-bench-v2";
export const CASES_PER_LANGUAGE_CATEGORY = 15;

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
  hasGoldSources: boolean;
  expectedVerdict: Verdict;
  actualVerdict: Verdict;
}

export interface ScoreSummary {
  total: number;
  verdictAccuracy: number;
  meanCitationRecall: number;
  citedCases: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
}

export interface BenchReport {
  datasetVersion: string;
  gitSha: string;
  startedAt: string;
  finishedAt: string;
  cases: CaseScore[];
  summary: ScoreSummary;
  byLanguage: Record<Lang, ScoreSummary>;
  byCategory: Record<BenchCategory, ScoreSummary>;
}

export async function loadDataset(path: string): Promise<BenchCase[]> {
  const raw = await readFile(path, "utf8");
  const cases = raw.split(/\r?\n/u).flatMap((line, index) => {
    if (!line.trim()) return [];
    const where = `${path}:${index + 1}`;
    try {
      return [parseCase(JSON.parse(line), where)];
    } catch (error) {
      throw new Error(`Invalid benchmark record at ${where}`, { cause: error });
    }
  });
  const ids = new Set<string>();
  for (const item of cases) {
    if (ids.has(item.id)) throw new Error(`Duplicate benchmark id: ${item.id}`);
    ids.add(item.id);
  }
  return cases;
}

function parseCase(value: unknown, where: string): BenchCase {
  const c = value as Partial<BenchCase> | null;
  const strings = (items: unknown): items is string[] =>
    Array.isArray(items) &&
    items.every((item) => typeof item === "string" && item.trim().length > 0);
  if (
    !c ||
    typeof c.id !== "string" ||
    !/^[a-z0-9-]+$/u.test(c.id) ||
    !c.lang ||
    !LANGS.includes(c.lang) ||
    !c.category ||
    !BENCH_CATEGORIES.includes(c.category) ||
    !c.expectedVerdict ||
    !VERDICTS.includes(c.expectedVerdict) ||
    !strings(c.turns) ||
    c.turns.length < (c.category === "multi_turn" ? 2 : 1) ||
    !strings(c.goldAnswerPoints) ||
    !c.goldAnswerPoints.length ||
    !strings(c.goldSources) ||
    (c.expectedVerdict === "answered" && !c.goldSources.length) ||
    c.goldSources.length !== new Set(c.goldSources).size
  ) {
    throw new Error(`Invalid benchmark fields at ${where}`);
  }
  return {
    id: c.id,
    lang: c.lang,
    category: c.category,
    turns: c.turns,
    goldAnswerPoints: c.goldAnswerPoints,
    goldSources: c.goldSources,
    expectedVerdict: c.expectedVerdict,
  };
}

export function validateBenchCoverage(dataset: BenchCase[]): void {
  for (const lang of LANGS) {
    const cases = dataset.filter((item) => item.lang === lang);
    const turns = new Set(cases.map((item) => JSON.stringify(item.turns)));
    if (turns.size !== cases.length) throw new Error(`Repeated scenario in ${lang}`);
    for (const category of BENCH_CATEGORIES) {
      const count = cases.filter((item) => item.category === category).length;
      if (count !== CASES_PER_LANGUAGE_CATEGORY) {
        throw new Error(
          `${lang}/${category}: expected ${CASES_PER_LANGUAGE_CATEGORY} cases, found ${count}`,
        );
      }
    }
  }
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
      expectedVerdict: c.expectedVerdict,
      actualVerdict: answer.verdict,
      hasGoldSources: c.goldSources.length > 0,
      citationRecall: goldSourceRecall(c.goldSources, answer.citations),
      latencyMs: answer.latencyMs,
    });
  }

  return {
    datasetVersion: meta.datasetVersion,
    gitSha: meta.gitSha,
    startedAt,
    finishedAt: new Date().toISOString(),
    cases: scores,
    summary: summarize(scores),
    byLanguage: Object.fromEntries(
      LANGS.map((lang) => [lang, summarize(scores.filter((s) => s.lang === lang))]),
    ) as Record<Lang, ScoreSummary>,
    byCategory: Object.fromEntries(
      BENCH_CATEGORIES.map((category) => [
        category,
        summarize(scores.filter((s) => s.category === category)),
      ]),
    ) as Record<BenchCategory, ScoreSummary>,
  };
}

function summarize(scores: CaseScore[]): ScoreSummary {
  const latencies = scores.map((s) => s.latencyMs).sort((a, b) => a - b);
  const cited = scores.filter((s) => s.hasGoldSources);
  return {
    total: scores.length,
    verdictAccuracy: scores.filter((s) => s.verdictCorrect).length / (scores.length || 1),
    meanCitationRecall: cited.reduce((sum, s) => sum + s.citationRecall, 0) / (cited.length || 1),
    citedCases: cited.length,
    p50LatencyMs: percentile(latencies, 0.5),
    p95LatencyMs: percentile(latencies, 0.95),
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
