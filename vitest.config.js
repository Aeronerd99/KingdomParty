import { defineConfig } from 'vitest/config';

// Uses Vitest's default file patterns, so a test is found wherever it is put.
export default defineConfig({
  test: {
    // The long bot games would otherwise fill every core, and tests that start real servers
    // beside them would run out of time.
    maxWorkers: '50%',
    // Starting a server takes seconds on a slow or busy computer.
    testTimeout: 20_000,
  },
});
