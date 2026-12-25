import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { settings } from '../../bench/page/scenarios.ts';

const styles = await readFile('webview/styles.css', 'utf8');
const themes = await readFile('bench/page/themes.css', 'utf8');

/** The variables set by the rule that has this selector. */
function variablesOf(selector: string): string[] {
  const start = themes.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return themes.slice(start, themes.indexOf('}', start)).match(/--vscode-[\w-]+(?=:)/g) ?? [];
}

it.each(settings.theme)('gives the "%s" theme of the bench every variable of the tab', (theme) => {
  const used = new Set(styles.match(/--vscode-[\w-]+/g));
  const set = new Set([...variablesOf(':root'), ...variablesOf(`[data-theme='${theme}']`)]);
  expect([...used].filter((name) => !set.has(name))).toEqual([]);
});
