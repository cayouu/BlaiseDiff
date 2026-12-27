import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import manifest from '../../package.json' with { type: 'json' };
import en from '../../package.nls.json' with { type: 'json' };
import { dictionaries } from '../../src/core/i18n.ts';
import { TAB_ICON } from '../../src/panel/html.ts';

const used = [...JSON.stringify(manifest).matchAll(/"%([^%"]+)%"/g)].map((match) => match[1]);
const shipped = readFileSync('.vscodeignore', 'utf8').split(/\r?\n/);

/** The texts of the manifest in each language of the tab, but English. */
const translations = Object.keys(dictionaries)
  .filter((locale) => locale !== 'en')
  .map((locale) => {
    const texts = readFileSync(`package.nls.${locale}.json`, 'utf8');
    return [locale, JSON.parse(texts) as typeof en] as const;
  });

it.each([['en', en] as const, ...translations])(
  'has the texts of the manifest in "%s"',
  (_, texts) => {
    expect(Object.keys(texts).sort()).toEqual([...new Set(used)].sort());
  },
);

it('starts with VS Code', () => {
  // The commit at the end of the line needs no command of BlaiseDiff to show, and the list of the
  // activity bar is ready before the first click.
  expect(manifest.activationEvents).toContain('onStartupFinished');
});

it('ships the logo and the icons of the activity bar and of the tab', () => {
  const [container] = manifest.contributes.viewsContainers.activitybar;
  const [view] = manifest.contributes.views.blaisediff;

  // The Marketplace refuses a logo in SVG, and VS Code draws the activity bar from an SVG.
  expect(manifest.icon).toMatch(/\.png$/);
  expect(container?.icon).toMatch(/\.svg$/);
  expect(view?.icon).toBe(container?.icon);
  for (const file of [manifest.icon, container?.icon, TAB_ICON]) {
    expect(file !== undefined && existsSync(file), file).toBe(true);
    expect(shipped).toContain(`!${file}`);
  }
});

it('has a button in the Source Control view, with the icon of the tab', () => {
  const { commands, menus } = manifest.contributes;
  const [button] = menus['scm/title'];
  const command = commands.find(({ command }) => command === button?.command);

  // Other extensions have source controls of their own.
  expect(button).toMatchObject({ when: 'scmProvider == git', group: 'navigation' });
  expect(command?.icon).toBe(TAB_ICON);
  // The palette already has the command that opens the tab.
  expect(menus.commandPalette).toContainEqual({ command: button?.command, when: 'false' });
});

it('ships the first steps, in each language', () => {
  const { commands, walkthroughs } = manifest.contributes;
  const [walkthrough] = walkthroughs;
  const outlineOf = (file: string) => readFileSync(file, 'utf8').match(/^(#+|-)(?= )/gm);

  expect(shipped).toContain('!media/walkthrough/**');
  expect(walkthrough?.steps).not.toHaveLength(0);
  for (const { description, media } of walkthrough?.steps ?? []) {
    // VS Code finds the page of its language by its name, and else shows the English one.
    expect(media.markdown).toMatch(/^media\/walkthrough\/\w+\.md$/);
    for (const [locale] of translations) {
      const translated = media.markdown.replace(/\.md$/, `.nls.${locale}.md`);
      expect(outlineOf(translated), translated).toEqual(outlineOf(media.markdown));
    }

    for (const texts of [en, ...translations.map(([, texts]) => texts)]) {
      const text = texts[description.slice(1, -1) as keyof typeof texts];
      for (const [, link] of text.matchAll(/\(command:(.+?)\)/g)) {
        expect(commands.map(({ command }) => command)).toContain(link);
      }
    }
  }
});

it('has no more tags than the Marketplace takes', () => {
  // It takes 30. The package has one more, which tells that the extension has a shortcut.
  expect(manifest.keywords.length + 1).toBeLessThanOrEqual(30);
  expect(new Set(manifest.keywords).size).toBe(manifest.keywords.length);
});

it('shows pictures that the repository has, and says what is in each one', () => {
  const readme = readFileSync('README.md', 'utf8');
  const pictures = [...readme.matchAll(/!\[(.*?)\]\((?!https:)(.+?)\)/g)];

  // The Marketplace takes them from the repository, and refuses those in SVG.
  expect(pictures).not.toHaveLength(0);
  for (const [, description, file = ''] of pictures) {
    expect(existsSync(file), file).toBe(true);
    expect(file).toMatch(/\.(gif|png)$/);
    expect(description, file).not.toBe('');
  }
});

it('says how to install it, on which VS Code, and where to ask', () => {
  const readme = readFileSync('README.md', 'utf8');
  const id = `${manifest.publisher}.${manifest.name}`;
  const oldest = manifest.engines.vscode.replace(/^\^(\d+\.\d+)\.0$/, '$1');

  expect(readme).toContain(`(https://marketplace.visualstudio.com/items?itemName=${id})`);
  expect(readme).toContain(`\`ext install ${id}\``);
  expect(new Set(readme.match(/VS Code [\d.]+(?= or later)/g))).toEqual(
    new Set([`VS Code ${oldest}`]),
  );
  expect(readme).toContain(`(${manifest.qna})`);
});

it('ships a changelog that starts with its version', () => {
  const [latest] = /^## .+$/m.exec(readFileSync('CHANGELOG.md', 'utf8')) ?? [];

  // VS Code and the Marketplace show it on the page of the extension.
  expect(latest?.split(' ')[1]).toBe(manifest.version);
  expect(shipped).toContain('!CHANGELOG.md');
});
