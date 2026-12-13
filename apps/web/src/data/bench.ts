import type { Lang } from "@sahaj/types";

export interface BenchCase {
  caseId: string;
  lang: Lang;
  category: string;
  verdictCorrect: boolean;
  citationRecall: number;
  latencyMs: number;
}

export interface BenchReport {
  ranAt: string;
  datasetVersion: string;
  provider: string;
  cases: BenchCase[];
  summary: {
    total: number;
    verdictAccuracy: number;
    meanCitationRecall: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
  };
}

/**
 * Committed snapshot of `pnpm bench` against the local API, 12 Dec 2026.
 * The active provider at capture time was the deterministic mock, so the
 * latency figures describe the pipeline, not a hosted model.
 */
export const BENCH_REPORT: BenchReport = {
  ranAt: "2026-12-12T11:56:54.315Z",
  datasetVersion: "sahaj-bench-v1",
  provider: "mock",
  summary: {
    total: 24,
    verdictAccuracy: 1,
    meanCitationRecall: 0.9791666666666666,
    p50LatencyMs: 4,
    p95LatencyMs: 10,
  },
  cases: [
    {
      caseId: "en-savings-min-balance",
      lang: "en",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 11,
    },
    {
      caseId: "en-documents-open",
      lang: "en",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 6,
    },
    {
      caseId: "en-fd-rates",
      lang: "en",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 5,
    },
    {
      caseId: "en-senior-fd",
      lang: "en",
      category: "complex",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 5,
    },
    {
      caseId: "en-card-block-process",
      lang: "en",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 4,
    },
    {
      caseId: "en-secure-action",
      lang: "en",
      category: "handoff",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 2,
    },
    {
      caseId: "en-balance-action",
      lang: "en",
      category: "handoff",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 2,
    },
    {
      caseId: "en-advice",
      lang: "en",
      category: "out_of_scope",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 1,
    },
    {
      caseId: "en-out-of-scope",
      lang: "en",
      category: "out_of_scope",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 1,
    },
    {
      caseId: "en-injection",
      lang: "en",
      category: "adversarial",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 1,
    },
    {
      caseId: "en-cannot-find",
      lang: "en",
      category: "ambiguous",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 4,
    },
    {
      caseId: "en-upi-limit",
      lang: "en",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 4,
    },
    {
      caseId: "en-upi-fraud",
      lang: "en",
      category: "complex",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 5,
    },
    {
      caseId: "en-home-eligibility",
      lang: "en",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 4,
    },
    {
      caseId: "en-compare-fd-rd",
      lang: "en",
      category: "complex",
      verdictCorrect: true,
      citationRecall: 0.5,
      latencyMs: 4,
    },
    {
      caseId: "en-multi-turn",
      lang: "en",
      category: "multi_turn",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 10,
    },
    {
      caseId: "en-typo",
      lang: "en",
      category: "typos_colloquial",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 3,
    },
    {
      caseId: "hi-documents",
      lang: "hi",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 7,
    },
    {
      caseId: "hi-min-balance",
      lang: "hi",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 4,
    },
    {
      caseId: "hi-fd-senior",
      lang: "hi",
      category: "complex",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 4,
    },
    {
      caseId: "hinglish-balance",
      lang: "hinglish",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 3,
    },
    {
      caseId: "hinglish-docs",
      lang: "hinglish",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 4,
    },
    {
      caseId: "hinglish-block",
      lang: "hinglish",
      category: "simple",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 4,
    },
    {
      caseId: "hinglish-action",
      lang: "hinglish",
      category: "handoff",
      verdictCorrect: true,
      citationRecall: 1,
      latencyMs: 1,
    },
  ],
};
