import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import manifest from '../../package.json' with { type: 'json' };
import fr from '../../package.nls.fr.json' with { type: 'json' };
import ja from '../../package.nls.ja.json' with { type: 'json' };
import en from '../../package.nls.json' with { type: 'json' };
import es from '../../package.nls.es.json' with { type: 'json' };
import zhCn from '../../package.nls.zh-cn.json' with { type: 'json' };
import { createTranslator, resolveLocale } from '../../src/core/i18n.ts';
import type { TestApi } from '../../src/extension.ts';
import type { GitApi, GitExtension } from '../../src/git/gitExtension.ts';
import { GitRepositories } from '../../src/git/repositories.ts';
import { listRepositories, OPEN } from '../../src/sidebar/repositoryList.ts';
import { eventually, findExtension, openProject, Page } from './tools.ts';

const VIEW_TYPE = 'blaisediff.main';

/** The user has not chosen any repository yet. */
const noMemory = { get: () => undefined, update: () => Promise.resolve(), keys: () => [] };

suite('BlaiseDiff', () => {
  let extension: vscode.Extension<TestApi>;
  const t = createTranslator(resolveLocale(vscode.env.language));

  /** What the list of the activity bar shows of a repository, and what it says of it. */
  const listed = (id: string | undefined) => {
    const { repositoryList } = extension.exports;
    const row = repositoryList.rows.find((row) => row.id === id);
    if (!row) return {};
    const item = repositoryList.getTreeItem(row);
    return {
      shown: [item.label, item.description],
      hover: item.tooltip,
      spoken: item.accessibilityInformation?.label,
      command: item.command,
    };
  };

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
    const texts = { en, es, fr, ja, 'zh-cn': zhCn }[language];
    const { description } = extension.packageJSON as typeof manifest;

    assert.equal(language, process.env['EXPECTED_LANGUAGE']);
    assert.equal(description, texts?.['extension.description']);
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

  test('opens the tab from the Source Control view, on the repository of the button', async () => {
    await vscode.commands.executeCommand('blaisediff.openFromSourceControl');
    await eventually(() => assert.equal(openTabs().length, 1));
    await vscode.window.tabGroups.close(openTabs());

    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.toString();
    const project = await openProject('linear');
    const page = await Page.open();
    // What VS Code gives to the command: the source control that has the button.
    const { rootUri } = project.repository;
    const source = vscode.scm.createSourceControl('git', 'Git', rootUri);
    try {
      await eventually(() => assert.equal(page.shown?.id, workspace));
      await vscode.commands.executeCommand('blaisediff.openFromSourceControl', source);
      await eventually(() => assert.equal(page.shown?.id, project.id));
    } finally {
      source.dispose();
      page.close();
      await project.close();
    }
  });

  test('has a shortcut that VS Code does not use, except in the terminal', async () => {
    const all = await readDefaultShortcuts();
    const own = all.filter(({ command }) => command === OPEN);
    assert.equal(own.length, 1);
    assert.equal(own[0]?.when, '!terminalFocus');

    const others = all.filter(({ key, command }) => key === own[0]?.key && command !== OPEN);
    for (const { command, when = '' } of others) assert.match(when, /^terminalFocus\b/, command);
  });

  test('lists the repository of the workspace in the activity bar', async () => {
    const { repositoryList } = extension.exports;
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.toString();
    await eventually(() => {
      assert.deepEqual(listed(workspace).shown, ['merge', 'main']);
      assert.equal(repositoryList.message, '');
    });
  });

  test('opens the tab when the icon of the activity bar shows the list', async () => {
    const { repositoryList } = extension.exports;
    await eventually(() => assert.equal(openTabs().length, 0));

    // What a click on the icon does.
    await vscode.commands.executeCommand('workbench.view.extension.blaisediff');
    try {
      await eventually(() => {
        assert.ok(repositoryList.visible);
        assert.equal(openTabs().length, 1);
      });
    } finally {
      await vscode.commands.executeCommand('workbench.view.explorer');
    }
  });

  test('leaves the tab to VS Code when it brings it back with the list', async () => {
    const { repositoryList } = extension.exports;
    // What a reload shows first: the tab of before, which VS Code has not handed over yet.
    const restored = vscode.window.createWebviewPanel(VIEW_TYPE, '', vscode.ViewColumn.One);
    try {
      await eventually(() => assert.equal(openTabs().length, 1));

      await vscode.commands.executeCommand('workbench.view.extension.blaisediff');
      await eventually(() => assert.ok(repositoryList.visible));
      await delay(500);
      assert.equal(openTabs().length, 1);
    } finally {
      restored.dispose();
      await vscode.commands.executeCommand('workbench.view.explorer');
    }
  });

  test('says why the list of the activity bar is empty', () => {
    const { event } = new vscode.EventEmitter<never>();
    const messageWith = (enabled: boolean, state: GitApi['state']) => {
      const api = {
        state,
        repositories: [],
        getRepository: () => null,
        onDidChangeState: event,
        onDidOpenRepository: event,
        onDidCloseRepository: event,
      } as unknown as GitApi;
      const git = { enabled, onDidChangeEnablement: event, getAPI: () => api };
      const repositories = new GitRepositories(git, noMemory);
      const { message } = listRepositories(repositories, t);
      repositories.dispose();
      return message;
    };

    assert.equal(messageWith(false, 'initialized'), t('repositories.unavailable'));
    assert.equal(messageWith(true, 'uninitialized'), t('repositories.loading'));
    assert.equal(messageWith(true, 'initialized'), t('repositories.none'));
  });

  test('opens the tab on the repository chosen in the activity bar', async () => {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.toString();
    const project = await openProject('linear');
    const page = await Page.open();
    try {
      await eventually(() => assert.equal(page.shown?.id, workspace));

      // A colleague pushed a commit, which the repository only fetched.
      await project.receive('late.txt', 'Late.\n');
      await project.run('fetch', '--quiet');
      await project.refresh();
      const behind = t('head.behind', { count: 1, upstream: 'origin/main' });
      // VS Code gives the drive of Windows in lower case, and writes it in upper case.
      const { fsPath } = project.repository.rootUri;
      const folder = fsPath.charAt(0).toUpperCase() + fsPath.slice(1);
      await eventually(() => {
        const { shown, hover, spoken } = listed(project.id);
        assert.deepEqual(shown, ['repository', 'main ↓1']);
        assert.equal(hover, `${folder}\n${behind}`);
        assert.equal(spoken, ['repository', 'main', behind].join(t('list.separator')));
      });

      const { command } = listed(project.id);
      assert.ok(command);
      const given: unknown[] = command.arguments ?? [];
      await vscode.commands.executeCommand(command.command, ...given);
      await eventually(() => assert.equal(page.shown?.id, project.id));
    } finally {
      page.close();
      await project.close();
    }
  });

  test('brings the tab back after the window reloads', async () => {
    /** Returns the first message of the page, or nothing if the tab stays blank. */
    const bringBack = async () => {
      // What VS Code does: it opens an empty tab, then hands it over to the extension.
      const panel = vscode.window.createWebviewPanel(VIEW_TYPE, '', vscode.ViewColumn.One);
      const firstMessage = new Promise((resolve) => panel.webview.onDidReceiveMessage(resolve));
      await extension.exports.mainPanel.deserializeWebviewPanel(panel);
      assert.match(panel.webview.html, new RegExp(`<html lang="${vscode.env.language}"`));
      const message = await Promise.race([firstMessage, delay(15_000)]);
      if (message === undefined) panel.dispose();
      return message;
    };
    // The page sends it once its script has run, which its security policy must allow. VS Code can
    // leave a tab blank when a previous one closed while it was loading: only then, another try.
    const message = (await bringBack()) ?? (await bringBack()) ?? (await bringBack());
    assert.deepEqual(message, { type: 'ready' });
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

interface Shortcut {
  key: string;
  command: string;
  when?: string;
}

/** The shortcuts of VS Code and of its extensions on this system, before those of the user. */
async function readDefaultShortcuts(): Promise<Shortcut[]> {
  const uri = vscode.Uri.parse('vscode://defaultsettings/keybindings.json');
  const text = (await vscode.workspace.openTextDocument(uri)).getText();
  // The commands that have no shortcut are in comments, after the list.
  return JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')) as Shortcut[];
}

function openTabs(): vscode.Tab[] {
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(({ input }) => input instanceof vscode.TabInputWebview)
    .filter(({ input }) => (input as vscode.TabInputWebview).viewType.endsWith(VIEW_TYPE));
}
