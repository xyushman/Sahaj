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
