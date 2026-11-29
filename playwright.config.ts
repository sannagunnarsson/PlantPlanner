import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5183', viewport: { width: 1600, height: 960 } },
  webServer: { command: 'npm run dev', url: 'http://localhost:5183', reuseExistingServer: true },
});
