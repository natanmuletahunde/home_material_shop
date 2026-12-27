import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: './test/global-setup.ts',
    maxWorkers: 5,
    testTimeout: 20_000,
    hookTimeout: 40_000,
  },
});
