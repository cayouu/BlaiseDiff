import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import manifest from '../../package.json' with { type: 'json' };
import fr from '../../package.nls.fr.json' with { type: 'json' };
import en from '../../package.nls.json' with { type: 'json' };
import type { TestApi } from '../../src/extension.ts';
import type { GitExtension } from '../../src/git/gitExtension.ts';
import { GitRepositories } from '../../src/git/repositories.ts';

const VIEW_TYPE = 'blaisediff.main';

suite('BlaiseDiff', () => {
  let extension: vscode.Extension<TestApi>;

  suiteSetup(async () => {
    const found = vscode.extensions.getExtension<TestApi>(`${manifest.publisher}.${manifest.name}`);
    assert.ok(found, 'The extension is not installed.');
    extension = found;
    await extension.activate();
    await loadFirstPage();
  });

  teardown(async () => {
    await vscode.window.tabGroups.close(openTabs());
  });

  test('speaks the language of VS Code', () => {
    const { language } = vscode.env;
    const texts = language === 'fr' ? fr : en;
    const { description } = extension.packageJSON as typeof manifest;

    assert.equal(language, process.env['EXPECTED_LANGUAGE']);
    assert.equal(description, texts['extension.description']);
  });

  test('finds the repository of the workspace', async () => {
    const { repositories } = extension.exports;
    await until(() => repositories.state.status === 'ready' && repositories.state.count === 1);
  });

  test('follows Git when the user turns it on', async () => {
    const real = vscode.extensions.getExtension<GitExtension>('vscode.git')?.exports;
    const enablement = new vscode.EventEmitter<boolean>();
    let ready = false;
    const git = {
      enabled: false,
      onDidChangeEnablement: enablement.event,
      getAPI() {
        if (!real || !ready) throw new Error('Git model not found');
        return real.getAPI(1);
      },
    };
    const repositories = new GitRepositories(git);
    assert.deepEqual(repositories.state, { status: 'unavailable' });

    // VS Code announces it just before `getAPI` works.
    git.enabled = true;
    enablement.fire(true);
    ready = true;
    await until(() => repositories.state.status === 'ready');
    repositories.dispose();
  });

  test('opens a single tab', async () => {
    await vscode.commands.executeCommand('blaisediff.open');
    await until(() => openTabs().length === 1);

    await vscode.commands.executeCommand('blaisediff.open');
    await delay(500);
    assert.equal(openTabs().length, 1);
  });

  test('brings the tab back after the window reloads', async () => {
    // What VS Code does: it opens an empty tab, then hands it over to the extension.
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, '', vscode.ViewColumn.One);
    const firstMessage = new Promise((resolve) => panel.webview.onDidReceiveMessage(resolve));
    await extension.exports.mainPanel.deserializeWebviewPanel(panel);

    // The page sends it once its script has run, which its security policy must allow.
    assert.deepEqual(await firstMessage, { type: 'ready' });
    assert.match(panel.webview.html, new RegExp(`<html lang="${vscode.env.language}"`));
  });
});

/**
 * The first page of a tab ever loaded in a profile makes VS Code set up a service worker. If that
 * tab closes before the end, the next one can stay blank for good. The tests are fast enough to
 * do that, so they let a first page load completely.
 */
async function loadFirstPage(): Promise<void> {
  const panel = vscode.window.createWebviewPanel(VIEW_TYPE, '', vscode.ViewColumn.One, {
    enableScripts: true,
  });
  const loaded = new Promise((resolve) => panel.webview.onDidReceiveMessage(resolve));
  panel.webview.html = '<script>acquireVsCodeApi().postMessage("loaded")</script>';
  await loaded;
  panel.dispose();
}

function openTabs(): vscode.Tab[] {
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(({ input }) => input instanceof vscode.TabInputWebview)
    .filter(({ input }) => (input as vscode.TabInputWebview).viewType.endsWith(VIEW_TYPE));
}

/** Waits for the condition. The test fails when its own time runs out. */
async function until(condition: () => boolean): Promise<void> {
  while (!condition()) await delay(50);
}
