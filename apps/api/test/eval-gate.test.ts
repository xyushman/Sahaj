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

it("blocks answer-quality and retrieval-quality regressions per language", () => {
  const summary = {
    total: 360,
    citedCases: 180,
    verdictAccuracy: 1,
    meanCitationRecall: 1,
    p50LatencyMs: 2,
    p95LatencyMs: 4,
  };
  const quality = { answerAccuracy: 0.7, meanCompleteness: 0.8, meanNdcgAt8: 0.9 };
  const baseline: RegressionBaseline = {
    datasetVersion: "v2",
    summary,
    byLanguage: { en: summary, hi: summary, hinglish: summary },
    quality,
    qualityByLanguage: { en: quality, hi: quality, hinglish: quality },
  };
  const report: RegressionBaseline = {
    ...baseline,
    quality: { ...quality, answerAccuracy: 0.75, meanCompleteness: 0.75 },
    qualityByLanguage: {
      ...baseline.qualityByLanguage,
      hi: { ...quality, meanNdcgAt8: 0 },
    },
  };
  expect(benchRegressions(report, baseline)).toEqual([
    "All meanCompleteness: 80.0% → 75.0%",
    "hi meanNdcgAt8: 90.0% → 0.0%",
  ]);
});
