/**
 * Builds the extension into `dist/`.
 *   --production  minified, without source maps nor tests: what users install
 *   --watch       builds again after each change
 */
import { rm } from 'node:fs/promises';
import { build, context, type BuildOptions } from 'esbuild';
import { extensionOptions, extensionTestOptions, webviewOptions } from './esbuildOptions.ts';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

const targets = production
  ? [extensionOptions, webviewOptions]
  : [extensionOptions, webviewOptions, extensionTestOptions];

const options = targets.map((target): BuildOptions => ({
  ...target,
  minify: production,
  sourcemap: !production,
  logLevel: 'info',
}));

await rm('dist', { recursive: true, force: true });

if (watch) {
  await Promise.all(options.map(async (target) => (await context(target)).watch()));
} else {
  await Promise.all(options.map((target) => build(target)));
}
