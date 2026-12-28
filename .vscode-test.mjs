import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@vscode/test-cli';

const version = process.env.VSCODE_VERSION ?? 'stable';
const profiles = fileURLToPath(new URL('.vscode-test/profiles', import.meta.url));

/** Each version and language has its own profile, so that they can run at the same time. */
const inLanguage = (language, files) => {
  const profile = join(profiles, `${version}-${language}`);
  addLanguage(language, join(profile, 'data'));
  addSettings(join(profile, 'data'));
  return {
    label: language,
    files,
    version,
    workspaceFolder: '.fixtures/merge',
    // The only one is `vscode.git`, which is part of VS Code.
    skipExtensionDependencies: true,
    launchArgs: [
      `--locale=${language}`,
      `--user-data-dir=${join(profile, 'data')}`,
      `--extensions-dir=${join(profile, 'extensions')}`,
    ],
    env: {
      EXPECTED_LANGUAGE: language,
      // Git gives the same results on every machine, whatever its settings.
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    },
    // Longer than a test needs on a slow machine: each of its waits has its own limit.
    mocha: { timeout: 60_000 },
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

function addSettings(userData) {
  const settings = {
    // The tests open repositories that are not in the workspace.
    'git.openRepositoryInParentFolders': 'always',
    // The files that they delete do not fill the trash of the developer.
    'git.discardUntrackedChangesToTrash': false,
  };
  mkdirSync(join(userData, 'User'), { recursive: true });
  writeFileSync(join(userData, 'User', 'settings.json'), JSON.stringify(settings));
}

export default defineConfig([
  inLanguage('en', 'dist/test/*.test.cjs'),
  // The other tests read and answer questions in English.
  ...['es', 'fr', 'ja', 'zh-cn'].map((language) =>
    inLanguage(language, 'dist/test/extension.test.cjs'),
  ),
]);
