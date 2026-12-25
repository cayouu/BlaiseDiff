import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@vscode/test-cli';

const version = process.env.VSCODE_VERSION ?? 'stable';
const profiles = fileURLToPath(new URL('.vscode-test/profiles', import.meta.url));

/** Each version and language has its own profile, so that they can run at the same time. */
const inLanguage = (language) => {
  const profile = join(profiles, `${version}-${language}`);
  addLanguage(language, join(profile, 'data'));
  return {
    label: language,
    files: 'dist/test/*.test.cjs',
    version,
    workspaceFolder: '.fixtures/merge',
    // The only one is `vscode.git`, which is part of VS Code.
    skipExtensionDependencies: true,
    launchArgs: [
      `--locale=${language}`,
      `--user-data-dir=${join(profile, 'data')}`,
      `--extensions-dir=${join(profile, 'extensions')}`,
    ],
    env: { EXPECTED_LANGUAGE: language },
    mocha: { timeout: 20_000 },
  };
};

/**
 * Registers a language the way VS Code does for a language pack. Installing the real pack is not
 * enough: VS Code only registers it while it runs, so a new profile always starts in English.
 * The translation is empty, since BlaiseDiff only depends on the language.
 */
function addLanguage(language, userData) {
  const translation = join(userData, 'translation.json');
  mkdirSync(userData, { recursive: true });
  writeFileSync(translation, JSON.stringify({ contents: {} }));
  writeFileSync(
    join(userData, 'languagepacks.json'),
    JSON.stringify({
      [language]: { hash: 'test', extensions: [], translations: { vscode: translation } },
    }),
  );
}

export default defineConfig([inLanguage('en'), inLanguage('fr')]);
