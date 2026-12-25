import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `test/extension` runs inside VS Code instead: npm run test:extension
    include: ['test/{unit,integration,webview}/**/*.test.{ts,tsx}'],
    // Tests that run many Git commands take several seconds on Windows, even more on a busy machine.
    testTimeout: 30_000,
  },
});
