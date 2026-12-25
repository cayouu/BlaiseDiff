import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `test/extension` runs inside VS Code instead: npm run test:extension
    include: ['test/{unit,integration,webview}/**/*.test.{ts,tsx}'],
    // Git must behave the same way on every machine, whatever its settings.
    env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    // Tests that run many Git commands take several seconds on Windows, even more on a busy machine.
    testTimeout: 30_000,
  },
});
