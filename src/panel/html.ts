import { textDirection, type Locale } from '../core/i18n.ts';

/** The icon of the tab, in the folder of the extension: the drop of the logo. */
export const TAB_ICON = 'media/tab.svg';

interface TabPage {
  locale: Locale;
  title: string;
  /** Where styles and fonts may come from. */
  cspSource: string;
  /** Random value, new for each page: only the script that carries it may run. */
  nonce: string;
  scriptUri: string;
  styleUri: string;
}

/** The page of the tab. What its policy does not list is blocked: inline code, network, images. */
export function renderHtml(page: TabPage): string {
  const policy = [
    "default-src 'none'",
    `script-src 'nonce-${page.nonce}'`,
    `style-src ${page.cspSource}`,
    `font-src ${page.cspSource}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

  return `<!doctype html>
<html lang="${page.locale}" dir="${textDirection(page.locale)}">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${escapeHtml(policy)}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(page.title)}</title>
    <link rel="stylesheet" href="${escapeHtml(page.styleUri)}" />
    <script defer nonce="${escapeHtml(page.nonce)}" src="${escapeHtml(page.scriptUri)}"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
