import { fileURLToPath } from "node:url";
import { BENCH_VERSION, loadDataset, validateBenchCoverage } from "./index";

/**
 * Live benchmark runner.
 *
 * Default: ask a running API to evaluate its own pipeline through
 * `POST /v1/admin/eval/run` (the same code path the admin console uses).
 * Offline: `--offline` validates the frozen dataset and coverage.
 */
async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const base = process.env.API_BASE ?? "http://localhost:8080";
  const token = process.env.ADMIN_TOKEN ?? "dev-admin-token";

  if (!args.has("--offline")) {
    try {
      const res = await fetch(`${base}/v1/admin/eval/run`, {
        method: "POST",
        headers: { "x-admin-token": token },
      });
      if (!res.ok) throw new Error(`API returned ${res.status}: ${await res.text()}`);
      const body = (await res.json()) as {
        summary: unknown;
        cases: Array<{ caseId: string; verdictCorrect: boolean; citationRecall: number }>;
      };
      console.log(JSON.stringify(body.summary, null, 2));
      const failed = body.cases.filter((item) => !item.verdictCorrect);
      if (failed.length > 0) {
        console.log(`\nVerdict misses (${failed.length}):`);
        for (const item of failed) console.log(`  - ${item.caseId}`);
      }
      console.log(`\nRan ${body.cases.length} live cases against ${base}.`);
      return;
    } catch (error) {
      console.error(`Live benchmark failed: ${error instanceof Error ? error.message : error}`);
      console.error(
        "Is the API running? Start it with `pnpm dev:api`, or use `pnpm bench --offline`.",
      );
      process.exitCode = 1;
      return;
    }
  }

  const datasetPath = fileURLToPath(new URL("../data/bench.jsonl", import.meta.url));
  const dataset = await loadDataset(datasetPath);
  validateBenchCoverage(dataset);
  console.log(`${BENCH_VERSION}: validated ${dataset.length} cases across EN, HI and Hinglish.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
