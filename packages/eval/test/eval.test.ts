import { describe, expect, it } from "vitest";
import { goldSourceRecall, runBench } from "../src";
import type { BenchCase } from "../src";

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
});
