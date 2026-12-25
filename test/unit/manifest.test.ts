import { expect, it } from 'vitest';
import manifest from '../../package.json' with { type: 'json' };
import fr from '../../package.nls.fr.json' with { type: 'json' };
import en from '../../package.nls.json' with { type: 'json' };

const used = [...JSON.stringify(manifest).matchAll(/"%([^%"]+)%"/g)].map((match) => match[1]);

it.each([
  ['English', en],
  ['French', fr],
])('has every text of the manifest in %s, and no other', (_language, texts) => {
  expect(Object.keys(texts).sort()).toEqual([...new Set(used)].sort());
});
