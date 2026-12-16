import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["apps/**/test/**/*.test.ts", "packages/**/test/**/*.test.ts"],
    environment: "node",
    // Tests must not inherit a developer's live-provider .env.
    env: {
      CHAT_PROVIDER: "mock",
      EMBEDDING_PROVIDER: "mock",
    },
    // Integration suites share one database and its active index pointer.
    fileParallelism: !process.env.DATABASE_URL,
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
