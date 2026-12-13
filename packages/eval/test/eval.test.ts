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
