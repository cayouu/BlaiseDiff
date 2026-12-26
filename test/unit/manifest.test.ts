import { existsSync, readFileSync } from 'node:fs';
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

it('ships the logo and the icon of the activity bar', () => {
  const [container] = manifest.contributes.viewsContainers.activitybar;
  const [view] = manifest.contributes.views.blaisediff;
  const shipped = readFileSync('.vscodeignore', 'utf8').split(/\r?\n/);

  // The Marketplace refuses a logo in SVG, and VS Code draws the activity bar from an SVG.
  expect(manifest.icon).toMatch(/\.png$/);
  expect(container?.icon).toMatch(/\.svg$/);
  expect(view?.icon).toBe(container?.icon);
  for (const file of [manifest.icon, container?.icon]) {
    expect(file !== undefined && existsSync(file), file).toBe(true);
    expect(shipped).toContain(`!${file}`);
  }
});
