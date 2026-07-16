import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/integration/**/*.test.ts"],
    setupFiles: ["test/integration/setup.ts"],
    // Shared DB + truncation between tests — run serially, not in parallel.
    fileParallelism: false,
    hookTimeout: 30000,
    testTimeout: 30000,
    passWithNoTests: true,
  },
});
