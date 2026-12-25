/**
 * Test bench: shows the tab in a plain browser, with simulated data and without VS Code.
 * The page, its security policy and its code are those of the extension.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { context } from 'esbuild';
import { webviewOptions } from '../scripts/esbuildOptions.ts';
import { renderHtml } from '../src/panel/html.ts';

const OUTPUT = '.bench';
const NONCE = 'bench';

const page = renderHtml({
  locale: 'en',
  title: 'BlaiseDiff',
  cspSource: "'self'",
  nonce: NONCE,
  scriptUri: 'webview.js',
  styleUri: 'webview.css',
})
  // Like VS Code, the bench gives the page its theme first, then `acquireVsCodeApi`.
  .replace('<head>', '<head>\n    <link rel="stylesheet" href="themes.css" />')
  .replace('</head>', `  <script nonce="${NONCE}" src="fakeHost.js"></script>\n  </head>`);

await mkdir(OUTPUT, { recursive: true });
await writeFile(`${OUTPUT}/tab.html`, page);

const bench = await context({
  ...webviewOptions,
  entryPoints: {
    webview: 'webview/main.tsx',
    index: 'bench/page/index.html',
    controls: 'bench/page/controls.ts',
    fakeHost: 'bench/page/fakeHost.ts',
    themes: 'bench/page/themes.css',
  },
  loader: { ...webviewOptions.loader, '.html': 'copy' },
  outdir: OUTPUT,
  sourcemap: true,
  logLevel: 'warning',
});

await bench.watch();
const { port } = await bench.serve({
  servedir: OUTPUT,
  host: '127.0.0.1',
  port: Number(process.env['PORT'] ?? 4173),
});
console.log(`Test bench: http://127.0.0.1:${port}/ (Ctrl+C to stop)`);
