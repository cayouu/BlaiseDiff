import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { answerWith, eventually, letUserAnswer, openProject, Page, type Project } from './tools.ts';

/** The branch `main` of the test repository has `price.js`, and its remote has the same. */
suite('Uncommitted changes', () => {
  let page: Page;
  let project: Project;
  let repository: string;

  setup(async () => {
    project = await openProject('conflict');
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await eventually(() => assert.equal(page.shown?.id, repository));
  });

  teardown(async () => {
    letUserAnswer();
    page.close();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await project.close();
  });

  const showsFiles = (files: Page['files']) =>
    eventually(() => assert.deepEqual(page.files, files));

  const showsRemote = (ahead: number, behind: number) =>
    eventually(() => {
      assert.deepEqual(page.shown?.upstream, { name: 'origin/main', ahead, behind });
    });

  const showsHead = (branch: string | undefined, operation?: string) =>
    eventually(() => {
      assert.equal(page.shown?.branch, branch);
      assert.equal(page.shown?.operation, operation);
    });

  const read = (path: string) => readFile(join(project.directory, path), 'utf8');

  /** Changes the files. Like a user, a test then waits for the page to show them. */
  async function change(files: Record<string, string>): Promise<void> {
    for (const [path, content] of Object.entries(files)) await project.write(path, content);
    await project.refresh();
  }

  function commit(text: string, { all = true, amend = false, push = false } = {}): void {
    page.ask({ type: 'commit', repository, draft: { text, amend }, all, push });
  }

  test('show again once a repository that VS Code could not read is opened again', async () => {
    const config = '.git/config';
    const settings = await read(config);
    await project.write(config, '[broken');
    const { repository: unreadable } = project;
    await Promise.allSettled([unreadable.status(), unreadable.status()]);
    await project.write(config, settings);

    await change({ 'price.js': 'export const price = 13;\n' });
    await showsFiles({ unstaged: 'price.js' });
  });

  test('go from the files to the remote without leaving the tab', async () => {
    await change({ 'price.js': 'export const price = 13;\n', 'new.txt': 'New\n' });
    await showsFiles({ unstaged: 'price.js', untracked: 'new.txt' });

    page.ask({ type: 'stage', repository, group: 'unstaged', paths: ['price.js'] });
    await showsFiles({ staged: 'price.js', untracked: 'new.txt' });

    page.ask({ type: 'draft', repository, draft: { text: 'Raise the price', amend: false } });
    commit('Raise the price', { all: false });
    await showsFiles({ untracked: 'new.txt' });
    await showsRemote(1, 0);
    await eventually(() => assert.equal(page.draft.text, ''));

    commit('Add a file');
    await showsFiles({});
    await showsRemote(2, 0);

    page.ask({ type: 'push', repository });
    await showsRemote(0, 0);
    assert.equal(
      await project.run('--git-dir', project.remote, 'log', '-2', '--format=%s', 'main'),
      'Add a file\nRaise the price',
    );
  });

  test('leave the index when the user unstages them', async () => {
    await project.run('mv', 'price.js', 'cost.js');
    await change({ 'new.txt': 'New\n' });
    await showsFiles({ staged: 'cost.js', untracked: 'new.txt' });
    page.ask({ type: 'stage', repository, group: 'untracked', paths: ['new.txt'] });
    await showsFiles({ staged: 'cost.js new.txt' });
    assert.equal(page.shown?.groups.staged[0]?.from, 'price.js');

    page.ask({ type: 'unstage', repository, paths: ['cost.js'] });
    await showsFiles({ staged: 'new.txt', unstaged: 'price.js', untracked: 'cost.js' });
  });

  test('stay as they are when the files of the page are out of date', async () => {
    await change({ 'price.js': 'export const price = 13;\n', 'new.txt': 'New\n' });
    await showsFiles({ unstaged: 'price.js', untracked: 'new.txt' });
    page.ask({ type: 'stage', repository, group: 'untracked', paths: ['new.txt'] });
    await showsFiles({ staged: 'new.txt', unstaged: 'price.js' });

    // Without any file, Git would stage or unstage everything.
    page.ask({ type: 'stage', repository, group: 'unstaged', paths: ['gone.txt'] });
    page.ask({ type: 'unstage', repository, paths: ['gone.txt'] });
    commit('Add a file', { all: false });
    await showsFiles({ unstaged: 'price.js' });
    assert.equal(await project.run('show', '--format=', '--name-only'), 'new.txt');
  });

  test('are only lost when the user confirms', async () => {
    await change({ 'price.js': 'export const price = 13;\n', 'new.txt': 'New\n' });
    await showsFiles({ unstaged: 'price.js', untracked: 'new.txt' });
    const discard = () => {
      page.ask({ type: 'discard', repository, group: 'unstaged', paths: ['price.js'] });
      page.ask({ type: 'discard', repository, group: 'untracked', paths: ['new.txt'] });
    };

    const questions = answerWith(undefined, undefined, 'Discard', 'Delete');
    discard();
    await eventually(() => {
      assert.deepEqual(questions, ['Discard the changes in “price.js”?', 'Delete “new.txt”?']);
    });
    await project.refresh();
    assert.equal(await read('price.js'), 'export const price = 13;\n');
    assert.equal(await read('new.txt'), 'New\n');

    discard();
    await showsFiles({});
    assert.equal(await read('price.js'), 'export const price = 12;\n');
  });

  test('can join the last commit', async () => {
    await change({ 'price.js': 'export const price = 13;\n' });
    // An empty message becomes the one of the commit to replace.
    page.ask({ type: 'draft', repository, draft: { text: '', amend: true } });
    await eventually(() => {
      assert.deepEqual(page.draft, { text: 'Raise the price', amend: true });
    });

    commit('Raise the price a lot', { amend: true });
    await showsFiles({});
    await showsRemote(1, 1);
    assert.deepEqual(page.draft, { text: '', amend: false });
    assert.equal(
      await project.run('log', '--format=%s'),
      'Raise the price a lot\nStart the project',
    );
  });

  test('share their message with the Source Control view', async () => {
    const { inputBox } = project.repository;
    page.ask({ type: 'draft', repository, draft: { text: 'From the tab', amend: false } });
    assert.equal(inputBox.value, 'From the tab');

    inputBox.value = 'From the view';
    await change({ 'new.txt': 'New\n' });
    await eventually(() => assert.equal(page.draft.text, 'From the view'));
  });

  test('can be pushed right after the commit, and never without it', async () => {
    const onRemote = (branch: string) =>
      project.run('--git-dir', project.remote, 'log', '-1', '--format=%s', branch);
    const isPushedTo = (upstream: string) =>
      eventually(() => {
        assert.equal(page.state.action, undefined);
        assert.equal(page.problem, undefined);
        assert.deepEqual(page.shown?.upstream, { name: upstream, ahead: 0, behind: 0 });
      });
    await change({ 'price.js': 'export const price = 13;\n' });
    await showsFiles({ unstaged: 'price.js' });
    commit('Raise the price', { push: true });
    await showsFiles({});
    await isPushedTo('origin/main');
    assert.equal(await onRemote('main'), 'Raise the price');

    await project.run('switch', '--quiet', '--create', 'feature/new');
    await change({ 'price.js': 'export const price = 14;\n' });
    await showsHead('feature/new');
    await showsFiles({ unstaged: 'price.js' });
    // Git refuses the commit: nothing must go to the remote.
    const hook = join(project.directory, '.git', 'hooks', 'pre-commit');
    await writeFile(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    commit('Raise it again', { push: true });
    await eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.problem?.action, 'commit');
    });
    assert.equal(page.shown?.upstream, undefined);

    await rm(hook);
    commit('Raise it again', { push: true });
    await isPushedTo('origin/feature/new');
    assert.equal(await onRemote('feature/new'), 'Raise it again');
  });

  test('can start a repository', async () => {
    // Like the clone of an empty repository: the branch follows one that the remote does not have.
    await project.run('switch', '--quiet', '--orphan', 'fresh');
    await project.run('config', 'branch.fresh.remote', 'origin');
    await project.run('config', 'branch.fresh.merge', 'refs/heads/fresh');
    await change({ 'new.txt': 'New\n' });
    await showsHead('fresh');
    await showsFiles({ untracked: 'new.txt' });
    assert.equal(page.shown?.commit, undefined);

    commit('Start again');
    await showsFiles({});
    const head = await project.run('rev-parse', 'HEAD');
    await eventually(() => assert.equal(page.shown?.commit, head));
    assert.equal(page.shown?.upstream, undefined);

    page.ask({ type: 'publish', repository });
    await eventually(() => assert.equal(page.shown?.upstream?.name, 'origin/fresh'));
  });

  suite('in the editor', () => {
    /** The tab next to the one of BlaiseDiff. */
    const neighbour = () => vscode.window.tabGroups.all[1]?.activeTab;

    const open = (group: 'conflicts' | 'staged' | 'unstaged' | 'untracked', path: string) =>
      page.ask({ type: 'open', repository, group, path, pin: true });

    /** The version that an address stands for: a reference of Git, or `file`. */
    const versionOf = (uri: vscode.Uri) =>
      uri.scheme === 'git' ? (JSON.parse(uri.query) as { ref: string }).ref : uri.scheme;

    async function opens(label: string, ...versions: string[]): Promise<void> {
      await eventually(() => {
        const tab = neighbour();
        const input = tab?.input;
        assert.equal(tab?.label, label);
        assert.equal(tab.isPreview, false);
        if (input instanceof vscode.TabInputTextDiff) {
          assert.deepEqual([input.original, input.modified].map(versionOf), versions);
        } else {
          assert.ok(input instanceof vscode.TabInputText);
          assert.deepEqual([versionOf(input.uri)], versions);
        }
      });
    }

    test('show what changed since the previous version', async () => {
      await vscode.commands.executeCommand('workbench.action.files.newUntitledFile');
      await change({ 'price.js': 'export const price = 13;\n', 'new.txt': 'New\n' });
      await project.run('add', 'price.js');
      await change({ 'price.js': 'export const price = 14;\n' });
      await showsFiles({ staged: 'price.js', unstaged: 'price.js', untracked: 'new.txt' });

      open('staged', 'price.js');
      await opens('price.js (Staged)', 'HEAD', '');
      open('unstaged', 'price.js');
      await opens('price.js (Not staged)', '~', 'file');
      open('untracked', 'new.txt');
      await opens('new.txt', 'file');
    });

    test('show the only version of a file that has no other', async () => {
      await change({ 'new.txt': 'New\n' });
      await project.run('add', 'new.txt');
      await project.run('rm', '--quiet', 'price.js');
      await project.refresh();
      await showsFiles({ staged: 'new.txt price.js' });

      open('staged', 'new.txt');
      await opens('new.txt (Staged)', '');
      open('staged', 'price.js');
      await opens('price.js (Deleted)', 'HEAD');
    });

    test('tell which commit a submodule is at', async () => {
      const add = ['-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add'];
      await project.run(...add, project.remote, 'lib');
      await project.run('commit', '--quiet', '--message=Add a library');
      await project.run('-C', 'lib', 'checkout', '--quiet', 'HEAD~1');
      await project.refresh();
      await showsFiles({ unstaged: 'lib' });

      open('unstaged', 'lib');
      await opens('lib (Not staged)', 'wt');
      const head = await project.run('-C', 'lib', 'rev-parse', 'HEAD');
      await eventually(() => {
        const text = vscode.window.activeTextEditor?.document.getText();
        assert.match(text ?? '', new RegExp(`^\\+Subproject commit ${head}`, 'm'));
      });
    });

    test('can be staged in part', async () => {
      const lines = Array.from({ length: 20 }, (_, index) => `Line ${index + 1}\n`);
      await project.write('text.txt', lines.join(''));
      await project.run('add', 'text.txt');
      await project.run('commit', '--quiet', '--message=Add a text');
      await change({
        'text.txt': lines.join('').replace('Line 2\n', 'Two\n').replace('Line 18\n', 'Eighteen\n'),
      });
      await showsFiles({ unstaged: 'text.txt' });
      open('unstaged', 'text.txt');
      await opens('text.txt (Not staged)', '~', 'file');

      // Where VS Code offers it, next to each block of the diff.
      const { menus } = (
        vscode.extensions.getExtension('vscode.git')?.packageJSON as {
          contributes: { menus: Record<string, { command: string; when: string }[]> };
        }
      ).contributes;
      const { when } = menus['diffEditor/gutter/hunk']?.find(
        ({ command }) => command === 'git.diff.stageHunk',
      ) ?? { when: '' };
      const pattern = /^diffEditorOriginalUri =~ \/(.+)\/$/.exec(when)?.[1];
      const { original } = neighbour()?.input as vscode.TabInputTextDiff;
      assert.ok(pattern, when);
      assert.match(original.toString(), new RegExp(pattern));

      await eventually(async () => {
        const editor = vscode.window.activeTextEditor;
        assert.ok(editor);
        editor.selection = new vscode.Selection(1, 0, 1, 1);
        await vscode.commands.executeCommand('git.stageSelectedRanges');
        const staged = await project.run('diff', '--cached', '--unified=0');
        assert.match(staged, /^\+Two$/m);
        assert.doesNotMatch(staged, /Eighteen/);
      });
      await showsFiles({ staged: 'text.txt', unstaged: 'text.txt' });
    });

    test('can be unstaged in part', async () => {
      await project.write('text.txt', 'One\nTwo\nThree\n');
      await project.run('add', 'text.txt');
      await project.run('commit', '--quiet', '--message=Add a text');
      await change({ 'text.txt': '1\nTwo\n3\n' });
      await project.run('add', 'text.txt');
      await project.refresh();
      await showsFiles({ staged: 'text.txt' });
      open('staged', 'text.txt');
      await eventually(() =>
        assert.match(
          vscode.window.tabGroups.activeTabGroup.activeTab?.label ?? '',
          /^text\.txt \(/,
        ),
      );

      await eventually(async () => {
        const editor = vscode.window.activeTextEditor;
        assert.equal(editor?.document.getText(), '1\nTwo\n3\n');
        editor.selection = new vscode.Selection(0, 0, 0, 1);
        await vscode.commands.executeCommand('git.unstageSelectedRanges');
        const staged = await project.run('diff', '--cached', '--unified=0');
        assert.match(staged, /^\+3$/m);
        assert.doesNotMatch(staged, /^\+1$/m);
      });
      await showsFiles({ staged: 'text.txt', unstaged: 'text.txt' });
    });
  });

  suite('that meet those of someone else', () => {
    test('go to the remote after a merge', async () => {
      await project.receive('other.txt', 'Other\n');
      page.ask({ type: 'fetch', repository });
      await showsRemote(0, 1);

      await change({ 'price.js': 'export const price = 13;\n' });
      commit('Raise the price');
      await showsRemote(1, 1);

      page.ask({ type: 'push', repository });
      await eventually(() => {
        assert.equal(page.problem?.reason, 'behind');
        assert.equal(page.problem.repository, repository);
      });

      const questions = answerWith(undefined, 'Merge');
      page.ask({ type: 'pull', repository });
      await eventually(() => assert.equal(questions.length, 1));
      assert.equal(page.problem, undefined);

      page.ask({ type: 'pull', repository });
      await showsRemote(2, 0);
      page.ask({ type: 'push', repository });
      await showsRemote(0, 0);
    });

    const resolve = (...paths: string[]) =>
      page.ask({ type: 'stage', repository, group: 'conflicts', paths });

    test('end a merge once the conflicts are resolved', async () => {
      await assert.rejects(project.run('merge', 'origin/feature/discount'));
      await project.refresh();
      await showsHead('main', 'merge');
      await showsFiles({ conflicts: 'notes.txt price.js' });
      const message = "Merge remote-tracking branch 'origin/feature/discount'";
      await eventually(() => assert.equal(page.draft.text, message));

      // To give up at the second question also cancels the first answer.
      const questions = answerWith('Delete the file', undefined, 'Keep the file', 'Stage anyway');
      resolve('notes.txt', 'price.js');
      await eventually(() => assert.equal(questions.length, 2));
      assert.match(questions[0] ?? '', /“notes\.txt” was deleted on our side/);
      assert.match(questions[1] ?? '', /“price\.js” still has conflict markers/);
      resolve('notes.txt', 'price.js');
      await showsFiles({ staged: 'notes.txt price.js' });

      commit(message, { all: false });
      await showsHead('main');
      await showsFiles({});
      await eventually(() => assert.equal(page.draft.text, ''));
      assert.equal(await project.run('log', '-1', '--merges', '--format=%s'), message);
    });

    test('lose a file that one side deleted, if the user agrees', async () => {
      await assert.rejects(project.run('merge', 'origin/feature/discount'));
      await project.refresh();
      await showsFiles({ conflicts: 'notes.txt price.js' });

      answerWith('Delete the file');
      resolve('notes.txt');
      await showsFiles({ conflicts: 'price.js' });
      await assert.rejects(read('notes.txt'), { code: 'ENOENT' });
    });

    test('wait for the end of a rebase', async () => {
      await assert.rejects(project.run('rebase', 'origin/feature/discount'));
      await project.refresh();
      await showsHead(undefined, 'rebase');
      await showsFiles({ conflicts: 'notes.txt price.js' });

      // The user already deleted the file: there is nothing left to ask.
      const questions = answerWith();
      await rm(join(project.directory, 'notes.txt'));
      resolve('notes.txt');
      await showsFiles({ conflicts: 'price.js', staged: 'notes.txt' });
      assert.deepEqual(questions, []);
    });
  });
});
