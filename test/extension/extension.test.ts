import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import manifest from '../../package.json' with { type: 'json' };
import fr from '../../package.nls.fr.json' with { type: 'json' };
import en from '../../package.nls.json' with { type: 'json' };
import type { TestApi } from '../../src/extension.ts';
import type { GitApi, GitExtension } from '../../src/git/gitExtension.ts';
import { GitRepositories } from '../../src/git/repositories.ts';
import { eventually, findExtension, Page } from './tools.ts';

const VIEW_TYPE = 'blaisediff.main';

/** The user has not chosen any repository yet. */
const noMemory = { get: () => undefined, update: () => Promise.resolve(), keys: () => [] };

suite('BlaiseDiff', () => {
  let extension: vscode.Extension<TestApi>;

  suiteSetup(async () => {
    extension = findExtension();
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
    const page = await Page.open();
    const folder = vscode.workspace.workspaceFolders?.[0];
    await eventually(() => {
      assert.equal(page.shown?.id, folder?.uri.toString());
      assert.equal(page.shown?.branch, 'main');
    });
    page.close();
  });

  test('says nothing more once the user closes the tab', async () => {
    const page = await Page.open();
    await eventually(() => assert.ok(page.shown));
    page.ask({ type: 'ready' });
    page.close(); // The extension is still reading the repository again.
    await delay(500);
    assert.deepEqual(page.late, []);
  });

  test('prefers the repository of the workspace to the first one that VS Code finds', () => {
    const { event } = new vscode.EventEmitter<never>();
    const [submodule, project] = ['/shop/vendor', '/shop'].map((path) => ({
      rootUri: vscode.Uri.file(path),
      state: { onDidChange: event },
    }));
    const api = {
      repositories: [submodule, project],
      getRepository: () => project,
      onDidChangeState: event,
      onDidOpenRepository: event,
      onDidCloseRepository: event,
    } as unknown as GitApi;
    const git = { enabled: true, onDidChangeEnablement: event, getAPI: () => api };

    const repositories = new GitRepositories(git, noMemory);
    assert.equal(repositories.shown, project);
    repositories.dispose();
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
    const repositories = new GitRepositories(git, noMemory);
    assert.deepEqual(await repositories.read(), { status: 'unavailable' });

    // VS Code announces it just before `getAPI` works.
    git.enabled = true;
    enablement.fire(true);
    ready = true;
    await eventually(async () => assert.equal((await repositories.read()).status, 'ready'));
    repositories.dispose();
  });

  test('opens a single tab', async () => {
    await vscode.commands.executeCommand('blaisediff.open');
    await eventually(() => assert.equal(openTabs().length, 1));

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
