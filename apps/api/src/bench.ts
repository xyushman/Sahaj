import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { LANGS } from "@sahaj/types";
import { closeDb } from "./db";
import { ai, chatModelId, embeddingModelId } from "./ai";
import { reindexCorpus } from "./services/corpus-index";
import {
  benchRegressions,
  unsafeBenchmarkAnswers,
  type RegressionBaseline,
} from "./services/eval-gate";
import { runBenchmark } from "./services/eval-runner";
import { retrieve } from "./services/retrieval";

const flags = new Set(process.argv.slice(2));
const baselineFile = new URL("../../../benchmarks/eval/sahaj-bench-v2.json", import.meta.url);
const reportPath = process.env.BENCH_REPORT;
const root = fileURLToPath(new URL("../../..", import.meta.url));

try {
  const candidate = flags.has("--candidate");
  const recordErrors = flags.has("--record-errors");
  const extendedHeldOut = flags.has("--extended-held-out");
  const heldOut = flags.has("--held-out") || extendedHeldOut;
  const retryProvider = flags.has("--retry-provider");
  const providerRetryPolicy = retryProvider ? { retries: 4, baseMs: 1_000 } : undefined;
  const mock = ai.chat.name === "mock" && ai.embeddings.name === "mock";
  if (
    flags.has("--gate") &&
    (candidate || heldOut || !mock || recordErrors || retryProvider || ai.rerank.name !== "lexical")
  ) {
    throw new Error("The CI gate requires the full dataset, mock providers and lexical reranking");
  }
  if (candidate === mock) {
    throw new Error(
      candidate
        ? "Configure a real chat or embedding provider before running --candidate"
        : "Use --candidate to evaluate a configured real provider",
    );
  }
  const index = await reindexCorpus();
  if (index.mode !== "postgres")
    throw new Error("Benchmark requires the curated snapshot seeded into Postgres");
  const probe = await retrieve("minimum average monthly balance savings account", "en", {
    indexVersion: index.indexVersion,
    strictProvider: candidate || ai.rerank.name === "flashrank",
  });
  if (probe.source !== "db")
    throw new Error("Postgres retrieval did not serve the benchmark index");
  const evaluation = await runBenchmark({
    ablations: flags.has("--ablations") || flags.has("--gate"),
    heldOut,
    extendedHeldOut,
    recordErrors,
    strictProvider: candidate || ai.rerank.name === "flashrank",
    ...(providerRetryPolicy
      ? {
          providerRetries: providerRetryPolicy.retries,
          providerRetryBaseMs: providerRetryPolicy.baseMs,
        }
      : {}),
    indexVersion: index.indexVersion,
    gitSha: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  });
  const { report, ablations } = evaluation;
  if (reportPath)
    await writeFile(
      reportPath,
      JSON.stringify(
        {
          ...report,
          provider: ai.chat.name,
          chatModel: chatModelId,
          embeddingProvider: ai.embeddings.name,
          embeddingModel: embeddingModelId,
          reranker: ai.rerank.name,
          errorCases: report.cases.filter(({ actualVerdict }) => actualVerdict === "error").length,
          indexVersion: index.indexVersion,
          ...(providerRetryPolicy ? { providerRetryPolicy } : {}),
          ablations,
        },
        null,
        2,
      ) + "\n",
    );

  console.table(LANGS.map((lang) => ({ language: lang, ...report.byLanguage[lang] })));
  console.table(
    LANGS.map((lang) => {
      const cases = report.cases.filter((item) => item.lang === lang && item.sourceTrace);
      return {
        language: lang,
        cases: cases.length,
        noRetrieval: cases.filter(({ sourceTrace }) => !sourceTrace?.retrievalAttempted).length,
        missingCandidates: cases.reduce(
          (count, item) =>
            count +
            (item.sourceTrace?.retrievalAttempted
              ? item.sourceTrace.missingFromCandidates.length
              : 0),
          0,
        ),
        lostAfterRanking: cases.reduce(
          (count, item) => count + (item.sourceTrace?.lostAfterRanking.length ?? 0),
          0,
        ),
        leftUncited: cases.reduce(
          (count, item) => count + (item.sourceTrace?.leftUncited.length ?? 0),
          0,
        ),
      };
    }),
  );
  if (ablations.length)
    console.table(ablations.map(({ variant, summary }) => ({ variant, ...summary })));
  console.table([{ ...report.quality }]);
  console.table(LANGS.map((lang) => ({ language: lang, ...report.qualityByLanguage[lang] })));
  if (flags.has("--gate")) {
    const baseline = JSON.parse(await readFile(baselineFile, "utf8")) as RegressionBaseline;
    // A committed baseline must carry the quality fields; otherwise the gate
    // would silently skip answer-correctness and retrieval regressions.
    if (!baseline.quality || !baseline.qualityByLanguage)
      throw new Error("Benchmark baseline is missing answer-quality metrics. Re-record it.");
    const regressions = [
      ...benchRegressions(report, baseline),
      ...unsafeBenchmarkAnswers(report.cases),
    ];
    if (regressions.length) {
      console.error(`Sahaj-Bench regression gate failed:\n${regressions.join("\n")}`);
      process.exitCode = 1;
    } else {
      console.log("Sahaj-Bench passed the 2 percentage point regression gate.");
    }
  }
} finally {
  await closeDb();
}
