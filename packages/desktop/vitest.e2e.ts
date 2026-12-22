import { defineConfig } from 'vitest/config';

/** A shell still starting can answer a poll later than the default second. */
const POLL_TIMEOUT_MS = 30_000;

export default defineConfig({
  test: {
    include: ['test-e2e/**/*.test.ts'],
    // Each file launches its own Electron shell; one at a time keeps their timings apart.
    fileParallelism: false,
    expect: { poll: { timeout: POLL_TIMEOUT_MS } },
  },
});
