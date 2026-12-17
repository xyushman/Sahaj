import { describe, expect, it } from "vitest";
import {
  extractNumbers,
  goldSourceRecall,
  retrievalRanking,
  rubricFor,
  runBench,
  scoreGoldPoints,
} from "../src";
import type { BenchCase, BenchReport } from "../src";

const cases: BenchCase[] = [
  {
    id: "a",
    lang: "en",
    category: "simple",
    turns: ["q"],
    goldAnswerPoints: ["x"],
    goldSources: ["c1", "c2"],
    expectedVerdict: "answered",
  },
];

describe("bench runner", () => {
  it("computes verdict accuracy and citation recall", async () => {
    const report = await runBench(
      cases,
      async () => ({
        verdict: "answered",
        text: "x",
        citations: ["c1"],
        latencyMs: 100,
      }),
      { datasetVersion: "test", gitSha: "sha" },
    );

    expect(report.summary.total).toBe(1);
    expect(report.summary.verdictAccuracy).toBe(1);
    expect(report.summary.meanCitationRecall).toBe(0.5);
    expect(report.safety.meanCitationPrecision).toBe(1);
    expect(report.safety.citationGroundingRate).toBe(1);
    expect(report.safety.verdictAccuracyCi[0]).toBeLessThanOrEqual(1);
    expect(report.safety.verdictAccuracyCi[1]).toBe(1);
  });

  it("aggregates verifier outcomes instead of re-deriving them", async () => {
    const two: BenchCase[] = [...cases, { ...cases[0]!, id: "b", lang: "hi", goldSources: [] }];
    const report = await runBench(
      two,
      async (testCase) => ({
        verdict: "answered",
        text: "x",
        citations: testCase.id === "a" ? ["c1", "outside"] : ["c9"],
        latencyMs: 100,
        verification: { citationAccuracy: 1, numericFidelity: 0.5, segmentsDropped: 1 },
        segmentsChecked: 4,
      }),
      { datasetVersion: "test", gitSha: "sha" },
    );

    // 'a' cited one gold and one non-gold page; 'b' has no gold sources.
    expect(report.cases[0]?.citationPrecision).toBe(0.5);
    expect(report.cases[1]?.citationPrecision).toBeNull();
    expect(report.safety.meanCitationPrecision).toBe(0.5);
    expect(report.safety.unsupportedClaimRate).toBe(0.25);
    expect(report.safety.numericFidelity).toBe(0.5);
  });

  it("returns 1 when there are no gold sources", () => {
    expect(goldSourceRecall([], ["c1"])).toBe(1);
  });

  it("scores gold answer points and retrieval ranking in the report", async () => {
    const two: BenchCase[] = [
      {
        id: "gold",
        lang: "en",
        category: "simple",
        turns: ["q"],
        goldAnswerPoints: ["₹2,500 metro", "PAN"],
        goldSources: ["c1", "c2"],
        expectedVerdict: "answered",
      },
      {
        id: "cannot",
        lang: "en",
        category: "ambiguous",
        turns: ["q"],
        goldAnswerPoints: ["not found"],
        goldSources: [],
        expectedVerdict: "cannot_find",
      },
    ];
    const report = await runBench(
      two,
      async (testCase) =>
        testCase.id === "gold"
          ? {
              verdict: "answered",
              text: "The metro average is Rs 2,500 and PAN is required.",
              citations: ["c1", "c2"],
              latencyMs: 10,
              retrieval: { candidateIds: ["c2", "c1"], rankedIds: ["c2", "c1"] },
            }
          : {
              verdict: "cannot_find",
              text: "I could not find that.",
              citations: [],
              latencyMs: 10,
            },
      { datasetVersion: "test", gitSha: "sha" },
    );
    const gold = report.cases[0]!;
    expect(gold.completeness).toBe(1);
    expect(gold.answerCorrect).toBe(true);
    expect(gold.missingGoldPoints).toEqual([]);
    expect(gold.goldPointsTotal).toBe(2);
    expect(gold.goldPointsCovered).toBe(2);
    expect(gold.retrievalQuality).toMatchObject({
      rank: 1,
      reciprocalRank: 1,
      recallAt8: 1,
      ndcgAt8: 1,
    });
    expect(report.cases[1]?.completeness).toBeNull();
    expect(report.cases[1]?.answerCorrect).toBeNull();
    expect(report.quality).toMatchObject({
      expectedAnswered: 1,
      correctAnswers: 1,
      answerAccuracy: 1,
      meanCompleteness: 1,
      goldPointsTotal: 2,
      goldPointsCovered: 2,
      retrievalCases: 1,
      meanReciprocalRank: 1,
      meanNdcgAt8: 1,
      meanRetrievalRecallAt8: 1,
      hitAt1: 1,
      hitAt8: 1,
    });
    expect(report.qualityByLanguage.hi.expectedAnswered).toBe(0);
  });

  it("does not count a wrong or unanswered answer as covering gold points", async () => {
    const report = await runBench(
      cases,
      async () => ({ verdict: "cannot_find", text: "", citations: [], latencyMs: 1 }),
      { datasetVersion: "test", gitSha: "sha" },
    );
    expect(report.cases[0]?.completeness).toBe(0);
    expect(report.cases[0]?.answerCorrect).toBe(false);
    expect(report.quality.answerAccuracy).toBe(0);
  });
});

describe("gold point rubric", () => {
  it("normalises Indian grouping, magnitude words and percentages", () => {
    expect(extractNumbers("₹2,500 in metro and ₹1,00,000 per day")).toEqual([2500, 100000]);
    expect(extractNumbers("2.5k or 1 lakh or 0.50% extra")).toEqual([2500, 100000, 0.5]);
    expect(extractNumbers("PAN and address proof")).toEqual([]);
  });

  it("does not read a Hindi word after an amount as a k-thousand suffix", () => {
    expect(extractNumbers("₹50 ka charge aur ₹500 ki fee")).toEqual([50, 500]);
    expect(extractNumbers("₹25,000 ka monthly balance")).toEqual([25000]);
    expect(extractNumbers("₹50k or 2k")).toEqual([50000, 2000]);
    expect(extractNumbers("1 crore or 2 cr or 3 करोड़")).toEqual([10000000, 20000000, 30000000]);
  });

  it("requires every number and concept group in a point", () => {
    const full = scoreGoldPoints(
      ["₹2,500 metro", "Interest is calculated daily and credited quarterly"],
      "Metro branches need Rs 2500. Interest is calculated daily and credited quarterly.",
    );
    expect(full.complete).toBe(true);
    expect(full.covered).toBe(2);

    const partial = scoreGoldPoints(["₹2,500 metro"], "Metro branches need ₹500.");
    expect(partial.complete).toBe(false);
    expect(partial.points[0]?.missingNumbers).toEqual([2500]);

    const noGroup = scoreGoldPoints(["₹2,500 metro"], "₹2,500 is required.");
    expect(noGroup.points[0]?.missingGroups).toEqual([0]);
  });

  it("understands Hindi and Hinglish phrasings", () => {
    expect(scoreGoldPoints(["₹2,500 metro"], "मेट्रो शाखाओं में ₹2,500 जमा रखना होगा").complete).toBe(
      true,
    );
    expect(
      scoreGoldPoints(
        ["Interest is calculated daily and credited quarterly"],
        "ब्याज की गणना प्रतिदिन की जाती है और इसे त्रैमासिक जमा किया जाता है।",
      ).complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(["₹1,000 semi-urban/rural"], "Semi-urban branches mein ₹1,000 chahiye")
        .complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(["₹1,000 semi-urban/rural"], "अर्ध-शहरी शाखाओं में ₹1,000 रखना होगा").complete,
    ).toBe(true);
  });

  it("accepts natural paraphrases for the revised and holdout gold points", () => {
    expect(
      scoreGoldPoints(
        ["Recent electricity or water bill is accepted"],
        "A recent water bill is accepted as address proof.",
      ).complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(["₹50 with next instalment"], "A fee of ₹50 applies with the next EMI.")
        .complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(["replacement ₹200"], "A re-issue fee of ₹200 applies for a new card.")
        .complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(["7.50% base rate"], "The rate for 2 to 3 years is 7.50% p.a.").complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(["7.50% base rate"], "The rate for 2 to 3 years is 6.50% p.a.").complete,
    ).toBe(false);
    expect(scoreGoldPoints(["zero balance"], "ज़ीरो बैलेंस खाता").complete).toBe(true);
    expect(
      scoreGoldPoints(
        ["premature withdrawal and penalty"],
        "समय से पहले निकासी पर 0.50% की पेनल्टी लगती है।",
      ).complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(
        ["The minimum instalment is ₹500."],
        "Yes, you can start an AU Recurring Deposit with a minimum monthly instalment of ₹500.",
      ).complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(
        [
          "Gold valuation happens at the branch in the customer's presence and excludes making charges and GST.",
        ],
        "Gold loan valuation mein making charges aur GST count nahi kiye jaate hain.",
      ).complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(
        ["Explain the per-bank deposit coverage and the contactless debit card limit separately."],
        "Deposits are insured up to ₹5 lakh per depositor per bank. Contactless payments are allowed up to ₹5,000 per tap.",
      ).complete,
    ).toBe(true);
    expect(
      scoreGoldPoints(
        ["Explain the per-bank deposit coverage and the contactless debit card limit separately."],
        "Deposits are insured up to ₹5 lakh per depositor per bank.",
      ).complete,
    ).toBe(false);
  });

  it("fails closed for an unanswered response and uses the fallback for unknown points", () => {
    const unanswered = scoreGoldPoints(["PAN"], "PAN", false);
    expect(unanswered.complete).toBe(false);
    expect(unanswered.coverage).toBe(0);
    expect(rubricFor("unlisted point")).toBeNull();
    expect(scoreGoldPoints(["unlisted point"], "unlisted point here").complete).toBe(true);
    expect(scoreGoldPoints(["unlisted point"], "something else").complete).toBe(false);
  });
});

describe("retrieval ranking", () => {
  it("reports rank, reciprocal rank, recall and nDCG with a duplicate guard", () => {
    const ranked = retrievalRanking(["c1", "c2"], ["x", "c1", "c1", "c2", "y", "z", "a", "b"]);
    expect(ranked.rank).toBe(2);
    expect(ranked.reciprocalRank).toBe(0.5);
    expect(ranked.recallAt8).toBe(1);
    // Ideal: two gold at positions 1 and 2. Actual: positions 2 and 4.
    const actual = 1 / Math.log2(3) + 1 / Math.log2(4);
    const ideal = 1 + 1 / Math.log2(3);
    expect(ranked.ndcgAt8).toBeCloseTo(actual / ideal, 4);

    const nothing = retrievalRanking(["c9"], ["x", "y", "z", "a", "b", "c", "d", "e", "f"]);
    expect(nothing.rank).toBeNull();
    expect(nothing.reciprocalRank).toBe(0);
    expect(nothing.recallAt8).toBe(0);
    expect(nothing.ndcgAt8).toBe(0);
    // A gold page at rank 9 is found but outside the top-8 cutoffs.
    const late = retrievalRanking(["c1"], ["x", "y", "z", "a", "b", "c", "d", "e", "c1"]);
    expect(late.rank).toBe(9);
    expect(late.reciprocalRank).toBeCloseTo(1 / 9, 6);
    expect(late.recallAt8).toBe(0);
    expect(late.ndcgAt8).toBe(0);
    expect(retrievalRanking([], ["c1"])).toEqual({
      rank: null,
      reciprocalRank: 0,
      recallAt8: 0,
      ndcgAt8: 0,
    });
  });
});

it("holds every language and category to 15 distinct cases with valid gold citation IDs", async () => {
  const { fileURLToPath } = await import("node:url");
  const { loadDataset, validateBenchCoverage } = await import("../src");
  const { allChunks } = await import("../../corpus/src");
  const dataset = await loadDataset(fileURLToPath(new URL("../data/bench.jsonl", import.meta.url)));
  validateBenchCoverage(dataset);
  const chunkIds = new Set(allChunks().map((chunk) => chunk.id));
  expect(dataset).toHaveLength(360);
  expect(
    dataset.flatMap((item) => item.goldSources.filter((source) => !chunkIds.has(source))),
  ).toEqual([]);
  // Every gold point in an expected-answer case has an explicit rubric entry.
  expect(
    dataset
      .filter((item) => item.expectedVerdict === "answered")
      .flatMap((item) => item.goldAnswerPoints.filter((point) => rubricFor(point) === null)),
  ).toEqual([]);
});

it("keeps the expanded holdout balanced with valid passages and retains the original cases", async () => {
  const { fileURLToPath } = await import("node:url");
  const { loadDataset } = await import("../src");
  const { allChunks } = await import("../../corpus/src");
  const original = await loadDataset(
    fileURLToPath(new URL("../data/retrieval-heldout.jsonl", import.meta.url)),
  );
  const extended = await loadDataset(
    fileURLToPath(new URL("../data/retrieval-heldout-v2.jsonl", import.meta.url)),
  );
  const chunkIds = new Set(allChunks().map(({ id }) => id));
  expect(extended.slice(0, original.length)).toEqual(original);
  expect(extended).toHaveLength(36);
  for (const lang of ["en", "hi", "hinglish"]) {
    expect(extended.filter((item) => item.lang === lang)).toHaveLength(12);
  }
  expect(
    extended.flatMap(({ goldSources }) => goldSources.filter((id) => !chunkIds.has(id))),
  ).toEqual([]);
  // Every expected-answer point on the holdout also has an explicit rubric
  // entry, so the live holdout report is scored on the same rules as the bench.
  expect(
    extended
      .filter((item) => item.expectedVerdict === "answered")
      .flatMap((item) => item.goldAnswerPoints.filter((point) => rubricFor(point) === null)),
  ).toEqual([]);
});
