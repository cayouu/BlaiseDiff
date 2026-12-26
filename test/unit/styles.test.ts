import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

const styles = await readFile('webview/styles.css', 'utf8');

/** The rules that take what they select out of the page, each with the query that it is in. */
function readHidden(): { query: string | undefined; selector: string }[] {
  const hidden = [];
  let query: string | undefined;
  for (const [, opened, closed, selector] of styles.matchAll(
    /^@container ([^{]+) \{$|^(\})$|^ *([^{}@\n]+) \{[^{}]*\bdisplay: none;[^{}]*\}/gm,
  )) {
    if (opened !== undefined) query = opened;
    else if (closed !== undefined) query = undefined;
    else if (selector !== undefined) hidden.push({ query, selector });
  }
  return hidden;
}

// The tests of the page have no layout: these read the rules themselves.
const hidden = readHidden();

it('keeps the hash of a commit in the list, however narrow it is', () => {
  // The hash is what finds a commit again, in the search or in a terminal.
  expect(hidden.filter(({ selector }) => /\.hash\b/.test(selector))).toEqual([]);
});

it('gives up the author first, then the date, when the list is narrow', () => {
  const widthUnder = (column: string) => {
    const rule = hidden.find(({ selector }) => selector === `.history .${column}`);
    const width = /^\(inline-size < (\d+)px\)$/.exec(rule?.query ?? '')?.[1];
    expect(width, column).toBeDefined();
    return Number(width);
  };
  expect(widthUnder('author')).toBeGreaterThan(widthUnder('date'));
});
