import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    env: { AI_MODE: "mock", ANIQ_DB_PATH: ":memory:", ANIQ_DATA_DIR: ".test-data", ANIQ_DISABLE_SCHEDULER: "1" },
    testTimeout: 30000,
    pool: "forks",
  },
});
