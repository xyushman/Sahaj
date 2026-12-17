import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  BENCH_VERSION,
  loadDataset,
  runBench,
  validateBenchCoverage,
  type BenchAnswer,
  type BenchCase,
  type BenchReport,
} from "@sahaj/eval";
import type { RequestedLang } from "@sahaj/types";
import { getIndexVersion } from "../db";
import { answerQuestion, type AnswerOptions } from "./answer";
import { clearSession } from "./memory";

const DATASET_PATH = fileURLToPath(
  new URL("../../../../packages/eval/data/bench.jsonl", import.meta.url),
);

const HELD_OUT_PATH = fileURLToPath(
  new URL("../../../../packages/eval/data/retrieval-heldout.jsonl", import.meta.url),
);

const EXTENDED_HELD_OUT_PATH = fileURLToPath(
  new URL("../../../../packages/eval/data/retrieval-heldout-v2.jsonl", import.meta.url),
);

type PipelineOverrides = Omit<NonNullable<AnswerOptions["evaluation"]>, "indexVersion">;
const variants = {
  "lexical-only": { retrieval: "lexical-only" },
  "vector-only": { retrieval: "vector-only" },
  "without-query-normalization": { normalize: false },
  "without-fact-registry": { facts: false },
  "without-verifier": { verifier: false },
} satisfies Record<string, PipelineOverrides>;

type AblationResult = Pick<BenchReport, "summary" | "byLanguage" | "byCategory"> & {
  variant: string;
};
let lastReport: BenchReport | null = null;
let running = false;
let lastStartedAt: string | null = null;
let lastError: string | null = null;

export async function runBenchmark(
  options: {
    ablations?: boolean;
    indexVersion?: number;
    gitSha?: string;
    heldOut?: boolean;
    extendedHeldOut?: boolean;
    recordErrors?: boolean;
    strictProvider?: boolean;
    providerRetries?: number;
    providerRetryBaseMs?: number;
    /** Stop the run when the provider degrades instead of scoring search-only fallbacks. */
    abortOnProviderFailure?: boolean;
  } = {},
): Promise<{ report: BenchReport; ablations: AblationResult[]; ranAt: string }> {
  if (running) throw new Error("A benchmark run is already in progress");
  running = true;
  lastError = null;
  lastStartedAt = new Date().toISOString();
  try {
    const dataset = await loadDataset(
      options.extendedHeldOut
        ? EXTENDED_HELD_OUT_PATH
        : options.heldOut
          ? HELD_OUT_PATH
          : DATASET_PATH,
    );
    if (!options.heldOut && !options.extendedHeldOut) validateBenchCoverage(dataset);
    const indexVersion = options.indexVersion ?? (await getIndexVersion());
    const meta = {
      datasetVersion: options.extendedHeldOut
        ? "sahaj-retrieval-heldout-v2"
        : options.heldOut
          ? "sahaj-retrieval-heldout-v1"
          : BENCH_VERSION,
      gitSha: options.gitSha ?? process.env.GIT_SHA ?? "local",
    };
    const evaluation = {
      indexVersion,
      strictProvider: options.strictProvider,
      ...(options.providerRetries !== undefined
        ? { providerRetries: options.providerRetries }
        : {}),
      ...(options.providerRetryBaseMs !== undefined
        ? { providerRetryBaseMs: options.providerRetryBaseMs }
        : {}),
    };
    const report = await runBench(
      dataset,
      (item) => runCase(item, evaluation, options.recordErrors, options.abortOnProviderFailure),
      meta,
    );
    const ablations: AblationResult[] = [];
    if (options.ablations) {
      for (const [variant, overrides] of Object.entries(variants)) {
        const result = await runBench(
          dataset,
          (item) => runCase(item, { ...evaluation, ...overrides }, options.recordErrors),
          meta,
        );
        ablations.push({
          variant,
          summary: result.summary,
          byLanguage: result.byLanguage,
          byCategory: result.byCategory,
        });
      }
    }
    lastReport = report;
    return { report, ablations, ranAt: report.finishedAt };
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    running = false;
    lastStartedAt = null;
  }
}

/**
 * Kick off a benchmark in the background so the admin HTTP request returns
 * immediately. The full 360-case live run takes minutes and would otherwise be
 * cut off by an upstream proxy timeout before the browser sees a response.
 */
export function startBenchmark(options: Parameters<typeof runBenchmark>[0] = {}): {
  startedAt: string;
} {
  if (running) throw new Error("A benchmark run is already in progress");
  // The free Gemini tier allows 15 requests per minute; a 429 quotes its
  // retryDelay (usually ~10-20 s). Give background runs enough attempts to
  // wait out two windows before treating the provider as degraded.
  const runOptions: Parameters<typeof runBenchmark>[0] = {
    providerRetries: 4,
    providerRetryBaseMs: 500,
    ...options,
    abortOnProviderFailure: true,
  };
  void runBenchmark(runOptions).catch((error: unknown) => {
    console.error(`[bench] run failed: ${error instanceof Error ? error.message : String(error)}`);
  });
  return { startedAt: lastStartedAt ?? new Date().toISOString() };
}

export function getLastBenchmark(): BenchReport | null {
  return lastReport;
}

export function isBenchmarkRunning(): boolean {
  return running;
}

export function getBenchmarkState(): {
  running: boolean;
  startedAt: string | null;
  error: string | null;
} {
  return { running, startedAt: lastStartedAt, error: lastError };
}

function providerAbortMessage(testCase: BenchCase, reason: string): string {
  if (reason === "quota") {
    return (
      `Gemini quota exhausted at case ${testCase.id}. The free-tier limit is per day; ` +
      "wait for it to reset (or switch to a key/project with quota) and run the benchmark again. " +
      "The previous report was left untouched."
    );
  }
  if (reason === "circuit_open") {
    return (
      `The writing model circuit breaker tripped at case ${testCase.id}. ` +
      "The provider is cooling down; wait briefly and run the benchmark again. " +
      "The previous report was left untouched."
    );
  }
  return (
    `The writing model failed at case ${testCase.id} (${reason}). ` +
    "The previous report was left untouched; run the benchmark again once the provider recovers."
  );
}

async function runCase(
  testCase: BenchCase,
  evaluation: NonNullable<AnswerOptions["evaluation"]>,
  recordErrors = false,
  abortOnProviderFailure = false,
): Promise<BenchAnswer> {
  const sessionId = randomUUID();
  const startedAt = Date.now();
  let last: Awaited<ReturnType<typeof answerQuestion>> | null = null;
  let retrieval: BenchAnswer["retrieval"];
  try {
    for (const turn of testCase.turns) {
      retrieval = undefined;
      last = await answerQuestion(turn, {
        sessionId,
        lang: requestedLang(testCase),
        useCache: false,
        evaluation: {
          ...evaluation,
          onRetrieval(candidateIds, rankedIds) {
            retrieval = { candidateIds, rankedIds };
          },
        },
      });
    }
    if (abortOnProviderFailure && last?.done.fallback) {
      throw new Error(providerAbortMessage(testCase, last.done.fallback.reason));
    }
    return {
      verdict: last?.done.verdict ?? "error",
      text: last?.segments.map((segment) => segment.text).join(" ") ?? "",
      citations:
        last?.done.verdict === "answered" ? last.citations.map((citation) => citation.id) : [],
      latencyMs: Date.now() - startedAt,
      verification: last?.done.verification,
      retrieval,
      segmentsChecked: last
        ? last.segments.length + (last.done.verification?.segmentsDropped ?? 0)
        : undefined,
    };
  } catch (error) {
    if (!recordErrors) throw error;
    console.warn(
      `[bench] ${testCase.id}: ${error instanceof Error ? error.name : "provider error"}`,
    );
    return {
      verdict: "error",
      text: "",
      citations: [],
      latencyMs: Date.now() - startedAt,
      retrieval,
    };
  } finally {
    clearSession(sessionId);
  }
}

function requestedLang(testCase: BenchCase): RequestedLang {
  if (testCase.lang === "hi") return "hi";
  if (testCase.lang === "en") return "en";
  return "auto";
}
