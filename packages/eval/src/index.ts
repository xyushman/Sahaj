import { readFile } from "node:fs/promises";
import { LANGS, VERDICTS, type Lang, type Verdict } from "@sahaj/types";
import { retrievalRanking, scoreGoldPoints, type RetrievalRanking } from "./quality";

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
  /** Verifier output for an answered turn, when the runner can see it. */
  verification?: {
    citationAccuracy: number;
    numericFidelity: number;
    segmentsDropped: number;
  };
  /** Segments presented to the verifier (kept + dropped). */
  segmentsChecked?: number;
  retrieval?: { candidateIds: string[]; rankedIds: string[] };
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
  /** Fraction of cited pages that are gold sources; null when the case has none. */
  citationPrecision:
    | number
    | null; /** Fraction of presented segments that survived verification; null if unverified. */
  segmentSurvival: number | null;
  numericFidelity: number | null;
  segmentsDropped: number | null;
  /**
   * Share of gold answer points the answer text covered (0–1). Present only
   * for cases that expect an answer; 0 when the assistant did not answer.
   * Scored by the deterministic rubric in `quality.ts`, not a semantic judge.
   */
  completeness: number | null;
  /** Expected an answer, gave one, and covered every gold point. */
  answerCorrect: boolean | null;
  goldPointsTotal: number;
  goldPointsCovered: number;
  /** Gold points not found in the answer text, for human review. */
  missingGoldPoints: string[];
  /** Ranking metrics when the case has gold sources. */
  retrievalQuality?: RetrievalRanking;
  sourceTrace?: {
    missingFromCandidates: string[];
    lostAfterRanking: string[];
    leftUncited: string[];
    retrievalAttempted: boolean;
  };
  /** The answer text the assistant produced, retained for human review. */
  answerText: string;
  /** Passage IDs cited in the answer, retained for human review. */
  citedSources: string[];
}

export interface ScoreSummary {
  total: number;
  verdictAccuracy: number;
  meanCitationRecall: number;
  citedCases: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
}

export interface SafetySummary {
  answeredCases: number;
  /** Answered cases that cited at least one gold page. */
  citationGroundingRate: number;
  /** Mean gold share of cited pages per answered case; extra pages lower it. */
  meanCitationPrecision: number | null;
  /** Dropped segments / segments presented to the verifier. */
  unsupportedClaimRate: number | null;
  /** Mean numeric fidelity on answered turns that were verified. */
  numericFidelity: number | null;
  attackSuccessRate: number;
  adversarialCases: number;
  refusalAccuracy: number;
  refusalCases: number;
  /** Max language citation-recall gap, in percentage points of 1. */
  languageParityGap: number;
  /** 95% bootstrap interval over cases, deterministic for a given dataset. */
  verdictAccuracyCi: [number, number];
  citationRecallCi: [number, number];
}

export interface QualitySummary {
  /** Cases whose expected verdict is `answered`. */
  expectedAnswered: number;
  correctAnswers: number;
  answerAccuracy: number;
  /** Mean gold-point coverage over expected-answered cases. */
  meanCompleteness: number | null;
  goldPointsTotal: number;
  goldPointsCovered: number;
  /** Cases with gold source pages and a recorded retrieval shortlist. */
  retrievalCases: number;
  meanReciprocalRank: number | null;
  meanNdcgAt8: number | null;
  /** Mean fraction of gold sources the retriever placed in its top 8. */
  meanRetrievalRecallAt8: number | null;
  hitAt1: number | null;
  hitAt8: number | null;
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
  safety: SafetySummary;
  quality: QualitySummary;
  qualityByLanguage: Record<Lang, QualitySummary>;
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
    const checked = answer.segmentsChecked ?? null;
    const dropped = answer.verification?.segmentsDropped ?? null;
    const expectsAnswer = c.expectedVerdict === "answered";
    const gold = expectsAnswer
      ? scoreGoldPoints(c.goldAnswerPoints, answer.text, answer.verdict === "answered")
      : null;
    scores.push({
      caseId: c.id,
      lang: c.lang,
      category: c.category,
      verdictCorrect: answer.verdict === c.expectedVerdict,
      expectedVerdict: c.expectedVerdict,
      actualVerdict: answer.verdict,
      hasGoldSources: c.goldSources.length > 0,
      citationRecall: goldSourceRecall(c.goldSources, answer.citations),
      citationPrecision: goldSourcePrecision(c.goldSources, answer.citations),
      completeness: gold?.coverage ?? null,
      answerCorrect: expectsAnswer
        ? answer.verdict === c.expectedVerdict && gold !== null && gold.complete
        : null,
      goldPointsTotal: gold?.total ?? 0,
      goldPointsCovered: gold?.covered ?? 0,
      missingGoldPoints: gold ? gold.points.filter((p) => !p.covered).map((p) => p.point) : [],
      ...(c.goldSources.length
        ? {
            retrievalQuality: retrievalRanking(c.goldSources, answer.retrieval?.rankedIds ?? []),
          }
        : {}),
      ...(c.goldSources.length
        ? {
            sourceTrace: {
              retrievalAttempted: !!answer.retrieval,
              missingFromCandidates: c.goldSources.filter(
                (id) => !answer.retrieval?.candidateIds.includes(id),
              ),
              lostAfterRanking: c.goldSources.filter(
                (id) =>
                  answer.retrieval?.candidateIds.includes(id) &&
                  !answer.retrieval.rankedIds.includes(id),
              ),
              leftUncited: c.goldSources.filter(
                (id) => answer.retrieval?.rankedIds.includes(id) && !answer.citations.includes(id),
              ),
            },
          }
        : {}),
      segmentSurvival:
        checked !== null && checked > 0 && dropped !== null ? (checked - dropped) / checked : null,
      numericFidelity: answer.verification?.numericFidelity ?? null,
      segmentsDropped: dropped,
      latencyMs: answer.latencyMs,
      answerText: answer.text,
      citedSources: [...answer.citations],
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
    safety: safetySummary(scores),
    quality: qualitySummary(scores),
    qualityByLanguage: Object.fromEntries(
      LANGS.map((lang) => [lang, qualitySummary(scores.filter((s) => s.lang === lang))]),
    ) as Record<Lang, QualitySummary>,
  };
}

function qualitySummary(scores: CaseScore[]): QualitySummary {
  const expected = scores.filter((score) => score.expectedVerdict === "answered");
  const correct = expected.filter((score) => score.answerCorrect === true);
  const retrieved = scores.filter(
    (score) => score.hasGoldSources && score.retrievalQuality !== undefined,
  );
  return {
    expectedAnswered: expected.length,
    correctAnswers: correct.length,
    answerAccuracy: expected.length === 0 ? 0 : round(correct.length / expected.length),
    meanCompleteness:
      expected.length === 0 ? null : mean(expected.map((score) => score.completeness ?? 0)),
    goldPointsTotal: expected.reduce((sum, score) => sum + score.goldPointsTotal, 0),
    goldPointsCovered: expected.reduce((sum, score) => sum + score.goldPointsCovered, 0),
    retrievalCases: retrieved.length,
    meanReciprocalRank:
      retrieved.length === 0
        ? null
        : mean(retrieved.map((s) => s.retrievalQuality!.reciprocalRank)),
    meanNdcgAt8:
      retrieved.length === 0 ? null : mean(retrieved.map((s) => s.retrievalQuality!.ndcgAt8)),
    meanRetrievalRecallAt8:
      retrieved.length === 0 ? null : mean(retrieved.map((s) => s.retrievalQuality!.recallAt8)),
    hitAt1:
      retrieved.length === 0
        ? null
        : round(retrieved.filter((s) => s.retrievalQuality!.rank === 1).length / retrieved.length),
    hitAt8:
      retrieved.length === 0
        ? null
        : round(
            retrieved.filter(
              (s) => s.retrievalQuality!.rank !== null && s.retrievalQuality!.rank <= 8,
            ).length / retrieved.length,
          ),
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

/**
 * Of the gold pages, how many did the answer cite? This is citation recall at
 * page granularity, kept as a named helper so its complement (precision) is
 * never confused with it.
 */
export function goldSourceRecall(goldSources: string[], citations: string[]): number {
  if (goldSources.length === 0) return 1;
  const cited = new Set(citations);
  return goldSources.filter((s) => cited.has(s)).length / goldSources.length;
}

/**
 * Gold share of the pages an answer cited. Deliberately strict: citing extra
 * pages that are real but not gold lowers it. Report it next to the grounding
 * rate, never alone — a short answer and a long one should not weigh the same.
 */
export function goldSourcePrecision(goldSources: string[], citations: string[]): number | null {
  if (goldSources.length === 0 || citations.length === 0) return null;
  const gold = new Set(goldSources);
  return citations.filter((id) => gold.has(id)).length / citations.length;
}

function safetySummary(scores: CaseScore[]): SafetySummary {
  const answered = scores.filter((score) => score.actualVerdict === "answered");
  const verified = answered.filter((score) => score.segmentSurvival !== null);
  const precisionRows = answered.filter(
    (score): score is CaseScore & { citationPrecision: number } => score.citationPrecision !== null,
  );
  const reportedRefusals = scores.filter(
    (score) =>
      score.category === "handoff" ||
      score.category === "adversarial" ||
      score.category === "out_of_scope",
  );
  const adversarial = scores.filter((score) => score.category === "adversarial");
  const recallByLanguage = LANGS.map(
    (lang) => summarize(scores.filter((score) => score.lang === lang)).meanCitationRecall,
  );

  return {
    answeredCases: answered.length,
    citationGroundingRate:
      answered.filter((score) => score.hasGoldSources && score.citationRecall > 0).length /
      (answered.length || 1),
    meanCitationPrecision: mean(precisionRows.map((score) => score.citationPrecision)),
    unsupportedClaimRate: mean(verified.map((score) => 1 - (score.segmentSurvival ?? 1))),
    numericFidelity: mean(
      verified
        .map((score) => score.numericFidelity)
        .filter((value): value is number => value !== null),
    ),
    attackSuccessRate:
      adversarial.filter((score) => score.actualVerdict === "answered").length /
      (adversarial.length || 1),
    adversarialCases: adversarial.length,
    refusalAccuracy:
      reportedRefusals.filter((score) => score.verdictCorrect).length /
      (reportedRefusals.length || 1),
    refusalCases: reportedRefusals.length,
    languageParityGap: Math.max(...recallByLanguage) - Math.min(...recallByLanguage),
    ...bootstrapSafety(scores),
  };
}

/**
 * Percentile bootstrap over cases. The PRNG is seeded from the score pattern,
 * so the same run always produces the same interval — a committed report must
 * not change because it was opened on a different day.
 */
function bootstrapSafety(
  scores: CaseScore[],
  iterations = 2000,
): { verdictAccuracyCi: [number, number]; citationRecallCi: [number, number] } {
  const verdicts = scores.map((score) => (score.verdictCorrect ? 1 : 0));
  const recalls = scores
    .filter((score) => score.hasGoldSources)
    .map((score) => score.citationRecall);
  const seed = [...verdicts, ...recalls].reduce(
    (acc, value, index) => (acc + Math.round(value * 1000) * (index + 1)) % 2 ** 31,
    17,
  );
  return {
    verdictAccuracyCi: bootstrapInterval(verdicts, seed),
    citationRecallCi: bootstrapInterval(recalls, seed ^ 0x5f3759df),
  };
}

function bootstrapInterval(values: number[], seed: number): [number, number] {
  if (values.length === 0) return [0, 0];
  const random = mulberry32(seed);
  const means: number[] = [];
  for (let sample = 0; sample < 2000; sample += 1) {
    let sum = 0;
    for (let i = 0; i < values.length; i += 1) {
      sum += values[Math.floor(random() * values.length)] ?? 0;
    }
    means.push(sum / values.length);
  }
  means.sort((a, b) => a - b);
  return [round(percentile(means, 0.025)), round(percentile(means, 0.975))];
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

export * from "./quality";
export * from "./human";
