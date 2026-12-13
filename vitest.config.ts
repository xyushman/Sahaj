import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["apps/**/test/**/*.test.ts", "packages/**/test/**/*.test.ts"],
    environment: "node",
    // Integration suites share one database and its active index pointer.
    fileParallelism: !process.env.DATABASE_URL,
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
