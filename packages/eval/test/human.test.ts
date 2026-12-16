import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildHumanEvalArtifacts,
  cohensKappa,
  HUMAN_SAMPLE_PER_LANGUAGE,
  loadDataset,
  parseRatingsCsv,
  parseRatingsJsonl,
  renderRatingsCsv,
  renderRatingsTemplate,
  scoreHumanEval,
  selectHumanSample,
  spearmanCorrelation,
  validateRatings,
  type BenchCase,
  type BenchReport,
  type CaseScore,
  type HumanAnswerKey,
  type RawHumanRating,
} from "../src";

const datasetPath = fileURLToPath(new URL("../data/bench.jsonl", import.meta.url));

function scoreFor(testCase: BenchCase, index: number): CaseScore {
  const expectsAnswer = testCase.expectedVerdict === "answered";
  return {
    caseId: testCase.id,
    lang: testCase.lang,
    category: testCase.category,
    verdictCorrect: true,
    citationRecall: 1,
    latencyMs: 10 + index,
    hasGoldSources: testCase.goldSources.length > 0,
    expectedVerdict: testCase.expectedVerdict,
    actualVerdict: testCase.expectedVerdict,
    citationPrecision: null,
    segmentSurvival: null,
    numericFidelity: null,
    segmentsDropped: null,
    completeness: expectsAnswer ? (index % 3) / 2 : null,
    answerCorrect: expectsAnswer ? index % 3 === 0 : null,
    goldPointsTotal: testCase.goldAnswerPoints.length,
    goldPointsCovered: expectsAnswer ? testCase.goldAnswerPoints.length : 0,
    missingGoldPoints: [],
    answerText: expectsAnswer ? `Answer for ${testCase.id}` : "I cannot find that.",
    citedSources: testCase.goldSources.slice(0, 1),
  };
}

function fakeReport(
  dataset: readonly BenchCase[],
): Pick<BenchReport, "datasetVersion" | "gitSha" | "cases"> {
  return {
    datasetVersion: "sahaj-bench-v2",
    gitSha: "test-sha",
    cases: dataset.map(scoreFor),
  };
}

function keyFor(blindIds: string[]): HumanAnswerKey {
  return {
    protocolVersion: "sahaj-human-eval-v1",
    datasetVersion: "sahaj-bench-v2",
    gitSha: "test-sha",
    seed: 7,
    sampleSize: blindIds.length,
    items: blindIds.map((blindId, index) => ({
      blindId,
      caseId: `case-${index}`,
      lang: index % 3 === 0 ? "en" : index % 3 === 1 ? "hi" : "hinglish",
      category: index % 2 === 0 ? "simple" : "handoff",
      expectedVerdict: index % 2 === 0 ? "answered" : "handoff",
      actualVerdict: index % 2 === 0 ? "answered" : "handoff",
      automated: {
        verdictCorrect: true,
        answerCorrect: index % 3 === 0,
        completeness: (index % 3) / 2,
        goldPointsTotal: 2,
        goldPointsCovered: 2,
        missingGoldPoints: [],
      },
    })),
  };
}

describe("human evaluation sample", () => {
  it("selects a deterministic stratified 60-case blind sample across languages and categories", async () => {
    const dataset = await loadDataset(datasetPath);
    const first = selectHumanSample(dataset, { seed: 20261216 });
    const second = selectHumanSample(dataset, { seed: 20261216 });
    const other = selectHumanSample(dataset, { seed: 99 });

    expect(first.sampleSize).toBe(60);
    expect(HUMAN_SAMPLE_PER_LANGUAGE).toBe(20);
    expect(first.items).toEqual(second.items);
    expect(first.items.map((item) => item.caseId)).not.toEqual(
      other.items.map((item) => item.caseId),
    );
    expect(new Set(first.items.map((item) => item.caseId)).size).toBe(60);
    expect(new Set(first.items.map((item) => item.blindId)).size).toBe(60);

    for (const lang of ["en", "hi", "hinglish"] as const) {
      const items = first.items.filter((item) => item.testCase.lang === lang);
      expect(items).toHaveLength(20);
      const counts = new Map<string, number>();
      for (const item of items) {
        counts.set(item.testCase.category, (counts.get(item.testCase.category) ?? 0) + 1);
      }
      expect(counts.size).toBe(8);
      for (const count of counts.values()) expect(count).toBeGreaterThanOrEqual(2);
    }
  });

  it("keeps the packet blind and produces matching answer key, templates and pending report", async () => {
    const dataset = await loadDataset(datasetPath);
    const artifacts = buildHumanEvalArtifacts(dataset, fakeReport(dataset), {
      seed: 20261216,
    });

    expect(artifacts.packet.sampleSize).toBe(60);
    expect(artifacts.answerKey.sampleSize).toBe(60);
    expect(artifacts.answerKey.gitSha).toBe("test-sha");
    expect(artifacts.packet.items.map((item) => item.blindId)).toEqual(
      artifacts.answerKey.items.map((item) => item.blindId),
    );
    const first = artifacts.packet.items[0]!;
    expect(first).not.toHaveProperty("caseId");
    expect(first).not.toHaveProperty("category");
    expect(first).not.toHaveProperty("lang");
    expect(first).not.toHaveProperty("systemVerdict");
    expect(first).not.toHaveProperty("automated");
    expect(first.citedSources.length).toBeGreaterThan(0);
    expect(Object.keys(artifacts.templates).sort()).toEqual([
      "template-rater-1.csv",
      "template-rater-2.csv",
      "template-rater-3.csv",
    ]);
    const templateLines = artifacts.templates["template-rater-1.csv"]!.trim().split("\n");
    expect(templateLines[0]).toBe("rater_id,blind_id,correctness,helpfulness,tone,safety,notes");
    expect(templateLines).toHaveLength(61);
    expect(templateLines[1]).toMatch(/^rater-1,H-\d{3},,,,,$/u);

    const pending = scoreHumanEval([], artifacts.answerKey);
    expect(pending.errors).toEqual([]);
    expect(pending.report.status).toBe("pending");
    expect(pending.report.totalRatings).toBe(0);
    expect(pending.report.raters).toEqual([]);
    for (const dimension of Object.values(pending.report.dimensions)) {
      expect(dimension.mean).toBeNull();
      expect(dimension.meanKappa).toBeNull();
      expect(dimension.pairwise).toEqual([]);
    }
    expect(pending.report.correlation.spearman).toBeNull();
    expect(pending.report.byLanguage.en.human.correctness).toBeNull();
    expect(pending.report.notes[0]).toContain("No human ratings");

    expect(() => buildHumanEvalArtifacts(dataset, fakeReport(dataset), { perLanguage: 4 })).toThrow(
      /at least 8/u,
    );
    const withoutAnswerText = fakeReport(dataset);
    for (const score of withoutAnswerText.cases) {
      delete (score as Partial<CaseScore>).answerText;
    }
    expect(() => buildHumanEvalArtifacts(dataset, withoutAnswerText)).toThrow(/no answerText/u);
  });
});

describe("human ratings parsing and validation", () => {
  it("round-trips a template through CSV with quoted notes and BOM stripping", () => {
    const csv = renderRatingsTemplate("rater-1", ["H-001", "H-002"]);
    const filled = csv
      .replace("rater-1,H-001,,,,,", 'rater-1,H-001,2,1,2,2,"Clear, cites 2 pages"')
      .replace("rater-1,H-002,,,,,", "rater-1,H-002,0,1,1,1,");
    const raw = parseRatingsCsv(`\uFEFF${filled}`);
    expect(raw).toHaveLength(2);
    expect(raw[0]).toMatchObject({
      raterId: "rater-1",
      blindId: "H-001",
      correctness: 2,
      helpfulness: 1,
      tone: 2,
      safety: 2,
      notes: "Clear, cites 2 pages",
    });
    expect(raw[1]).toMatchObject({
      raterId: "rater-1",
      blindId: "H-002",
      correctness: 0,
    });
    expect(raw[1]).not.toHaveProperty("notes");
    const validation = validateRatings(raw, ["H-001", "H-002"]);
    expect(validation.errors).toEqual([]);
    expect(validation.warnings).toEqual([]);
    expect(renderRatingsCsv(validation.ratings)).toContain(
      'rater-1,H-001,2,1,2,2,"Clear, cites 2 pages"',
    );
  });

  it("parses JSONL ratings and reports row-level validation errors", () => {
    const jsonl = [
      JSON.stringify({
        raterId: "rater-2",
        blindId: "H-001",
        correctness: 2,
        helpfulness: 2,
        tone: 1,
        safety: 2,
      }),
      JSON.stringify({
        raterId: "rater-2",
        blindId: "H-002",
        correctness: 3,
        helpfulness: 1.5,
        tone: 1,
        safety: 1,
      }),
      JSON.stringify({
        raterId: "rater-2",
        blindId: "H-001",
        correctness: 2,
        helpfulness: 2,
        tone: 1,
        safety: 2,
      }),
    ].join("\n");
    const raw = parseRatingsJsonl(jsonl);
    const validation = validateRatings(raw, ["H-001", "H-002"]);
    expect(validation.ratings).toHaveLength(1);
    expect(validation.errors.some((error) => error.includes("correctness must be"))).toBe(true);
    expect(validation.errors.some((error) => error.includes("helpfulness must be"))).toBe(true);
    expect(validation.errors.some((error) => error.includes("duplicate"))).toBe(true);
    expect(validation.warnings).toHaveLength(1);
    expect(validation.warnings[0]).toContain("rater-2: 1 of 2 items unrated");
    expect(() => parseRatingsJsonl("{bad")).toThrow(/Invalid JSONL/u);

    const templateRaw = parseRatingsCsv(renderRatingsTemplate("rater-1", ["H-001"]));
    const blank = validateRatings(templateRaw, ["H-001"]);
    expect(blank.ratings).toEqual([]);
    expect(blank.errors.every((error) => error.includes("blank/invalid"))).toBe(true);

    const unknown = validateRatings(
      [
        {
          raterId: "rater-1",
          blindId: "H-999",
          correctness: 2,
          helpfulness: 2,
          tone: 2,
          safety: 2,
        },
      ],
      ["H-001"],
    );
    expect(unknown.errors[0]).toContain("unknown blind_id H-999");
  });
});

describe("agreement statistics", () => {
  it("computes unweighted and quadratic weighted Cohen's kappa", () => {
    const kappa = cohensKappa([0, 0, 1, 1, 2, 2], [0, 1, 1, 1, 2, 2]);
    expect(kappa.n).toBe(6);
    expect(kappa.agreement).toBe(0.8333);
    expect(kappa.kappa).toBe(0.75);
    expect(kappa.weightedKappa).toBe(0.8571);

    expect(cohensKappa([2, 2, 2], [2, 2, 2])).toEqual({
      n: 3,
      agreement: 1,
      kappa: null,
      weightedKappa: null,
    });
    expect(cohensKappa([], [])).toEqual({
      n: 0,
      agreement: null,
      kappa: null,
      weightedKappa: null,
    });
    expect(cohensKappa([0, 1], [1, 0]).kappa).toBe(-1);
    expect(cohensKappa([0, 1, 2], [2, 1, 0]).agreement).toBe(0.3333);
    expect(() => cohensKappa([0], [])).toThrow(/equal-length/u);
    expect(() => cohensKappa([0], [3])).toThrow(/out of range/u);
  });

  it("computes Spearman rank correlation with ties and returns null for tiny samples", () => {
    expect(spearmanCorrelation([1, 2, 3, 4], [10, 20, 30, 40])).toBe(1);
    expect(spearmanCorrelation([1, 2, 3, 4], [40, 30, 20, 10])).toBe(-1);
    expect(spearmanCorrelation([1, 2], [1, 2])).toBeNull();
    expect(spearmanCorrelation([1, 1, 1], [1, 2, 3])).toBeNull();
    // Ties use average ranks: [2, 1, 2] ties ranks 2 and 3 -> 2.5.
    expect(spearmanCorrelation([2, 1, 2, 3], [1, 2, 2, 4])).toBe(0.5);
  });

  it("scores a completed two-rater sample with pairwise kappa, per-language groups and correlation", () => {
    const blindIds = ["H-001", "H-002", "H-003", "H-004", "H-005", "H-006"];
    const answerKey = keyFor(blindIds);
    const raterA: RawHumanRating[] = blindIds.map((blindId, index) => ({
      raterId: "rater-1",
      blindId,
      correctness: index % 2 === 0 ? 2 : 1,
      helpfulness: index % 3 === 0 ? 1 : 2,
      tone: 2,
      safety: 2,
    }));
    const raterB: RawHumanRating[] = blindIds.map((blindId, index) => ({
      raterId: "rater-2",
      blindId,
      correctness: index === 5 ? 0 : index % 2 === 0 ? 2 : 1,
      helpfulness: index % 3 === 0 ? 1 : 2,
      tone: 2,
      safety: 1,
    }));

    const partial = scoreHumanEval(raterA, answerKey, {
      generatedAt: "2026-12-16T00:00:00.000Z",
    });
    expect(partial.errors).toEqual([]);
    expect(partial.report.status).toBe("in_progress");
    expect(partial.report.raters).toEqual(["rater-1"]);
    expect(partial.report.coverage).toEqual([{ raterId: "rater-1", rated: 6, missing: 0 }]);
    expect(partial.report.notes.some((note) => note.includes("recommends 3"))).toBe(true);

    const complete = scoreHumanEval([...raterA, ...raterB], answerKey, {
      generatedAt: "2026-12-16T00:00:00.000Z",
    });
    expect(complete.errors).toEqual([]);
    expect(complete.report.status).toBe("complete");
    expect(complete.report.raters).toEqual(["rater-1", "rater-2"]);
    expect(complete.report.recommendedRatersMet).toBe(false);
    expect(complete.report.correlation.n).toBe(6);
    expect(complete.report.correlation.spearman).not.toBeNull();

    const correctness = complete.report.dimensions.correctness;
    expect(correctness.mean).toBe(1.4167);
    expect(correctness.byRater).toEqual({ "rater-1": 1.5, "rater-2": 1.3333 });
    expect(correctness.pairwise).toHaveLength(1);
    expect(correctness.pairwise[0]!.raters).toEqual(["rater-1", "rater-2"]);
    expect(correctness.pairwise[0]!.n).toBe(6);
    expect(correctness.meanKappa).not.toBeNull();
    expect(correctness.minKappa).toBe(correctness.maxKappa);
    expect(complete.report.dimensions.tone.pairwise[0]!.kappa).toBeNull();
    expect(complete.report.dimensions.safety.pairwise[0]!.agreement).toBe(0);

    expect(complete.report.byLanguage.en.cases).toBe(2);
    expect(complete.report.byLanguage.en.ratedCases).toBe(2);
    expect(complete.report.byLanguage.en.human.correctness).not.toBeNull();
    expect(complete.report.byLanguage.en.automatedAnswerAccuracy).toBe(1);
    // Only the expected-answered case counts toward completeness; it scored 0.
    expect(complete.report.byLanguage.en.automatedMeanCompleteness).toBe(0);
    expect(complete.report.byCategory.simple.cases).toBe(3);
    expect(complete.report.byCategory.handoff.cases).toBe(3);

    const incomplete = scoreHumanEval(
      raterA.filter((rating) => rating.blindId !== "H-006"),
      answerKey,
    );
    expect(incomplete.report.status).toBe("in_progress");
    expect(incomplete.report.coverage[0]).toEqual({
      raterId: "rater-1",
      rated: 5,
      missing: 1,
    });
    expect(incomplete.warnings[0]).toContain("1 of 6 items unrated");
  });
});
