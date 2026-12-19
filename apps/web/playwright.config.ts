import { defineConfig } from '@playwright/test';
export default defineConfig({
  testMatch: 'tests/*.spec.ts',
  ...(process.env.DAWNPROOF_CONNECTED_QA === '1' && {
    webServer: {
      command: 'npm run synthetic',
      url: 'http://127.0.0.1:3123/login',
      timeout: 60000,
      reuseExistingServer: false,
    },
  }),
  workers: 1,
  timeout: 120000,
  use: { channel: 'chrome', headless: true, reducedMotion: 'reduce', acceptDownloads: true },
});
