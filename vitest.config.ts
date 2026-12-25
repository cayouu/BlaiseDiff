import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `test/extension` runs inside VS Code instead: npm run test:extension
    include: ['test/{unit,integration}/**/*.test.ts'],
  },
});
