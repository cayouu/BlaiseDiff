import { describe, expect, it } from 'vitest';
import { renderHtml } from '../../src/panel/html.ts';

const page = {
  locale: 'fr',
  title: 'BlaiseDiff',
  cspSource: "'self' https://*.vscode-cdn.net",
  nonce: 'abc123',
  scriptUri: 'webview.js',
  styleUri: 'webview.css',
} as const;

describe('renderHtml', () => {
  it('blocks everything except the script, the styles and the fonts of the extension', () => {
    const policy = /"Content-Security-Policy" content="([^"]*)"/.exec(renderHtml(page))?.[1];
    expect(policy?.split('; ')).toEqual([
      "default-src 'none'",
      "script-src 'nonce-abc123'",
      "style-src 'self' https://*.vscode-cdn.net",
      "font-src 'self' https://*.vscode-cdn.net",
      "base-uri 'none'",
      "form-action 'none'",
    ]);
  });

  it('has a single script, which carries the nonce', () => {
    expect(renderHtml(page).match(/<script[^>]*>/g)).toEqual([
      '<script defer nonce="abc123" src="webview.js">',
    ]);
  });

  it('states the language and its direction', () => {
    expect(renderHtml(page)).toContain('<html lang="fr" dir="ltr">');
  });

  it('escapes what it receives', () => {
    const html = renderHtml({
      ...page,
      title: '</title><script>alert(1)</script>',
      scriptUri: 'webview.js?a=1&b="2"',
    });
    expect(html).toContain('<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>');
    expect(html).toContain('src="webview.js?a=1&amp;b=&quot;2&quot;"');
  });
});
