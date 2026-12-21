import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testIgnore: /resilience\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    browserName: 'chromium',
    channel: 'chrome',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  },
  webServer: [
    {
      command: 'npm --prefix ../api run build && npm --prefix ../api run start',
      url: 'http://127.0.0.1:3000/v1/health',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'node ../../scripts/admin-e2e-server.mjs',
      url: 'http://127.0.0.1:5175',
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      command: 'node ../../scripts/partner-e2e-server.mjs',
      url: 'http://127.0.0.1:5176',
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
});
