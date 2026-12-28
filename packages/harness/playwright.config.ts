import { defineConfig, devices } from '@playwright/test';

// Needs "pnpm build" first: these use the pages and games in the dist folders.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
});
