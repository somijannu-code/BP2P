import { defineConfig } from '@playwright/test';
import path from 'path';

// Started by scripts/e2e/browser-tests.sh, which prepares a throwaway local database and the app.
const baseURL = process.env.E2E_BASE_URL || 'http://localhost:3100';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(baseURL)) throw new Error('Browser tests run only against an app on this machine.');

export default defineConfig({
  testDir: '.',
  outputDir: path.join(__dirname, '../test-results'),
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: Number(process.env.E2E_WORKERS || 2),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]] : [['list']],
  use: {
    baseURL, locale: 'en-IN', timezoneId: 'Asia/Kolkata', screenshot: 'only-on-failure', trace: 'retain-on-failure',
    serviceWorkers: 'block',
  },
});
