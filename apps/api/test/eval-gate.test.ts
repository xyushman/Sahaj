import { expect, it } from "vitest";
import { benchRegressions, type RegressionBaseline } from "../src/services/eval-gate";

it("blocks a local language regression even when overall results improve", () => {
  const language = {
    total: 120,
    citedCases: 60,
    verdictAccuracy: 0.8,
    meanCitationRecall: 0.8,
    p50LatencyMs: 2,
    p95LatencyMs: 4,
  };
  const baseline: RegressionBaseline = {
    datasetVersion: "v2",
    summary: { ...language, total: 360, citedCases: 180 },
    byLanguage: { en: language, hi: language, hinglish: language },
  };
  const report: RegressionBaseline = {
    ...baseline,
    summary: { ...baseline.summary, verdictAccuracy: 0.82 },
    byLanguage: { ...baseline.byLanguage, hi: { ...language, meanCitationRecall: 0.77 } },
  };
  expect(benchRegressions(report, baseline)).toEqual(["hi meanCitationRecall: 80.0% → 77.0%"]);
  expect(benchRegressions(baseline, baseline)).toEqual([]);
});
