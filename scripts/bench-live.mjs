#!/usr/bin/env node
/**
 * Live chat-provider evaluation, separate from the deterministic CI gate.
 *
 *   pnpm bench:live                 # 36-case holdout, Gemini chat
 *   BENCH_REPORT=... pnpm bench:live
 *
 * Retrieval stays on the frozen mock-embedding index and lexical rerank so the
 * measurement isolates the grounded prompt + chunks path. The report carries
 * provider/model/timestamps and its own retry policy; it never overwrites the
 * committed mock baseline. Missing keys skip with exit 2, matching prove:gemini.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const baseline = resolve(root, "benchmarks/eval/sahaj-bench-v2.json");
const args = process.argv.slice(2);
const hasDataset = args.some((arg) => arg === "--held-out" || arg === "--extended-held-out");
const datasetArgs = hasDataset ? [] : ["--extended-held-out"];
const report = resolve(
  root,
  process.env.BENCH_REPORT ?? "benchmarks/eval/sahaj-live-gemini-heldout-v2.json",
);

if (report === baseline) {
  console.error("Refusing to write a live report over the committed mock baseline.");
  process.exit(1);
}

function hasGeminiKey() {
  if (process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_API_KEYS?.trim()) return true;
  try {
    const env = readFileSync(resolve(root, ".env"), "utf8");
    return /^GEMINI_API_KEY=\S+/m.test(env) || /^GEMINI_API_KEYS=\S+/m.test(env);
  } catch {
    return false;
  }
}

if (!hasGeminiKey()) {
  console.log("SKIPPED: no GEMINI_API_KEY or GEMINI_API_KEYS in the environment or .env");
  process.exit(2);
}

const result = spawnSync(
  process.execPath,
  [
    "--import",
    "tsx",
    "apps/api/src/bench.ts",
    "--candidate",
    "--retry-provider",
    ...datasetArgs,
    ...args,
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      CHAT_PROVIDER: "gemini",
      EMBEDDING_PROVIDER: "mock",
      RERANK_PROVIDER: "lexical",
      // A transient upstream outage should fail the run only after retries,
      // not open the process-level breaker and silently turn later cases into
      // search_only.
      LLM_BREAKER_FAILURES: "100000",
      LLM_TIMEOUT_MS: process.env.LLM_TIMEOUT_MS ?? "45000",
      BENCH_REPORT: report,
    },
  },
);

if (!existsSync(report)) {
  console.error(`Live benchmark did not write its report to ${report}`);
  process.exit(result.status || 1);
}
process.exit(result.status ?? 1);
