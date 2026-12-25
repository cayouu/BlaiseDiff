import type { BuildOptions } from 'esbuild';

/** Runs in the Node.js of VS Code. 1.108, the oldest supported version, ships Node.js 22. */
const host: BuildOptions = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outExtension: { '.js': '.cjs' },
  external: ['vscode'],
};

export const extensionOptions: BuildOptions = {
  ...host,
  entryPoints: ['src/extension.ts'],
  outdir: 'dist',
};

export const extensionTestOptions: BuildOptions = {
  ...host,
  entryPoints: ['test/extension/*.test.ts'],
  outdir: 'dist/test',
};

/** Runs in the browser of VS Code. 1.108, the oldest supported version, ships Chromium 142. */
export const webviewOptions: BuildOptions = {
  bundle: true,
  platform: 'browser',
  target: 'chrome142',
  format: 'iife',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  loader: { '.ttf': 'file' },
  assetNames: '[name]',
  entryPoints: { webview: 'webview/main.tsx' },
  outdir: 'dist/webview',
};
