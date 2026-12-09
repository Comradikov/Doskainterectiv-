import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/library",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: process.env.LIBRARY_TEST_URL ?? "http://127.0.0.1:8091",
    browserName: "chromium",
    viewport: { width: 1280, height: 850 },
    launchOptions: {
      executablePath: process.env.LIBRARY_CHROMIUM || undefined,
    },
    trace: "retain-on-failure",
  },
});
