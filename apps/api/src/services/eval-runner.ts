import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadDataset, runBench, type BenchAnswer, type BenchCase, type BenchReport } from "@sahaj/eval";
import type { RequestedLang } from "@sahaj/types";
import { answerQuestion } from "./answer";

const DATASET_PATH = fileURLToPath(new URL("../../../../packages/eval/data/bench.jsonl", import.meta.url));

let lastReport: BenchReport | null = null;
let running = false;

export interface EvalRunResult {
  report: BenchReport;
  ranAt: string;
  datasetPath: string;
}

export async function runBenchmark(): Promise<EvalRunResult> {
  if (running) throw new Error("A benchmark run is already in progress");
  running = true;

  try {
    const dataset = await loadDataset(DATASET_PATH);
    const report = await runBench(
      dataset,
      async (testCase) => runCase(testCase),
      {
        datasetVersion: "sahaj-bench-v1",
        gitSha: process.env.GIT_SHA ?? "local",
      },
    );

    lastReport = report;
    return { report, ranAt: new Date().toISOString(), datasetPath: DATASET_PATH };
  } finally {
    running = false;
  }
}

export function getLastBenchmark(): BenchReport | null {
  return lastReport;
}

export function isBenchmarkRunning(): boolean {
  return running;
}

async function runCase(testCase: BenchCase): Promise<BenchAnswer> {
  const sessionId = randomUUID();
  const startedAt = Date.now();
  let last: Awaited<ReturnType<typeof answerQuestion>> | null = null;

  for (const turn of testCase.turns) {
    last = await answerQuestion(turn, {
      sessionId,
      lang: requestedLang(testCase),
      useCache: false,
    });
  }

  return {
    verdict: last?.done.verdict ?? "error",
    text: last?.segments.map((segment) => segment.text).join(" ") ?? "",
    citations: last?.citations.map((citation) => citation.id) ?? [],
    latencyMs: Date.now() - startedAt,
  };
}

function requestedLang(testCase: BenchCase): RequestedLang {
  if (testCase.lang === "hi") return "hi";
  if (testCase.lang === "en") return "en";
  return "auto";
}
