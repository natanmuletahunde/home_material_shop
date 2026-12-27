module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/test/**/*.test.{ts,tsx}'],
  moduleNameMapper: { '\\.css$': '<rootDir>/test/empty.js' },
  // The computer may be busy with the other checks at the same time.
  testTimeout: 20_000,
  setupFiles: ['<rootDir>/test/setup.ts'],
};
