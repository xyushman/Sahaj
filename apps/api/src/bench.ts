import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { LANGS } from "@sahaj/types";
import { closeDb } from "./db";
import { ai } from "./ai";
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
  if (ai.chat.name !== "mock" || ai.embeddings.name !== "mock") {
    throw new Error(
      "The reproducible benchmark requires CHAT_PROVIDER=mock and EMBEDDING_PROVIDER=mock",
    );
  }
  const index = await reindexCorpus();
  if (index.mode !== "postgres")
    throw new Error("Benchmark requires the curated snapshot seeded into Postgres");
  const probe = await retrieve("minimum average monthly balance savings account", "en", {
    indexVersion: index.indexVersion,
  });
  if (probe.source !== "db")
    throw new Error("Postgres retrieval did not serve the benchmark index");
  const evaluation = await runBenchmark({
    ablations: flags.has("--ablations") || flags.has("--gate"),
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
          embeddingProvider: ai.embeddings.name,
          indexVersion: index.indexVersion,
          ablations,
        },
        null,
        2,
      ) + "\n",
    );

  console.table(LANGS.map((lang) => ({ language: lang, ...report.byLanguage[lang] })));
  if (ablations.length)
    console.table(ablations.map(({ variant, summary }) => ({ variant, ...summary })));
  if (flags.has("--gate")) {
    const baseline = JSON.parse(await readFile(baselineFile, "utf8")) as RegressionBaseline;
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
