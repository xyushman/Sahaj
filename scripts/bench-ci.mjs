#!/usr/bin/env node
/**
 * The CI gate, pinned to the deterministic stack.
 *
 * A developer's .env may point at a real provider; the gate must still measure
 * the same mock + lexical configuration that the committed baseline was taken
 * on. Anything else is a different benchmark, not a regression check.
 *
 *   node scripts/bench-ci.mjs
 */
import { spawnSync } from "node:child_process";

const result = spawnSync(process.execPath, ["--import", "tsx", "apps/api/src/bench.ts", "--gate"], {
  stdio: "inherit",
  env: {
    ...process.env,
    CHAT_PROVIDER: "mock",
    EMBEDDING_PROVIDER: "mock",
    RERANK_PROVIDER: "lexical",
  },
});

process.exit(result.status ?? 1);
