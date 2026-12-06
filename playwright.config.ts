import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 75000,
  use: {
    baseURL: process.env.DOSKA_TEST_URL ?? 'http://127.0.0.1:8080',
    viewport: { width: 1440, height: 900 },
    browserName: 'chromium',
    actionTimeout: 10000,
    launchOptions: { executablePath: process.env.DOSKA_CHROMIUM || undefined },
    trace: 'retain-on-failure',
  },
});
