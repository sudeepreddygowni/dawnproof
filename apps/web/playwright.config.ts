import { defineConfig } from '@playwright/test';
export default defineConfig({
  testMatch: 'tests/*.spec.ts',
  workers: 1,
  timeout: 120000,
  use: { channel: 'chrome', headless: true, reducedMotion: 'reduce', acceptDownloads: true },
});
