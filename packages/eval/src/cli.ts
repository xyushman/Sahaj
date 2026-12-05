import { fileURLToPath } from "node:url";
import { loadDataset, runBench } from "./index";

/**
 * Phase 1 smoke runner: proves the dataset loads and the report shape works.
 * It does NOT call the real API yet (Phase 3 will wire `runCase` to staging).
 */
async function main(): Promise<void> {
  const datasetPath =
    process.argv[2] ?? fileURLToPath(new URL("../datasets/smoke.jsonl", import.meta.url));
  const dataset = await loadDataset(datasetPath);

  const report = await runBench(
    dataset,
    async (c) => ({
      verdict: c.expectedVerdict,
      text: "smoke placeholder",
      citations: c.goldSources,
      latencyMs: 0,
    }),
    { datasetVersion: "smoke-v0", gitSha: process.env.GIT_SHA ?? "local" },
  );

  console.log(JSON.stringify(report.summary, null, 2));
  console.log(`Loaded ${dataset.length} cases from ${datasetPath}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
