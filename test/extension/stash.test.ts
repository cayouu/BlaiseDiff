import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { Commit } from '../../src/protocol.ts';
import {
  answerWith,
  eventually,
  letUserAnswer,
  openProject,
  Page,
  pretendClaudeCode,
  readNotices,
  typeWith,
  type Project,
} from './tools.ts';

/** The test repository starts with two stashes, one on `main` and one on `feature/search`. */
suite('Stashes', () => {
  let page: Page;
  let project: Project;
  let repository: string;

  setup(async () => {
    project = await openProject('stash');
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await showsStashes('Show the total: first try', 'WIP on feature/search');
  });

  teardown(async () => {
    letUserAnswer();
    page.close();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await project.close();
  });

  const stashes = () => page.state.stashes?.stashes ?? [];

  /** What Git writes after the colon names a commit, whose hash is not always as short. */
  const showsStashes = (...messages: string[]) =>
    eventually(() => {
      const shown = stashes().map(({ message }) => message.replace(/^(WIP on [^:]+):.*/, '$1'));
      assert.deepEqual(shown, messages);
    });

  const showsFiles = (files: Page['files']) =>
    eventually(() => assert.deepEqual(page.files, files));

  const read = async (path: string) => {
    const content = await readFile(join(project.directory, path), 'utf8');
    return content.replaceAll('\r\n', '\n');
  };

  /** Changes files. Like a user, a test then waits for the page to show them. */
  async function change(files: Record<string, string>): Promise<void> {
    for (const [path, content] of Object.entries(files)) await project.write(path, content);
    await project.refresh();
  }

  function act(type: 'applyStash' | 'popStash' | 'dropStash', index: number): void {
    const stash = stashes()[index];
    assert.ok(stash);
    page.ask({ type, repository, stash: stash.hash });
  }

  /** The names of the stashes among the commits, each with the first commit that follows it. */
  const rows = () => {
    const { commits = [] } = page.state.history ?? {};
    const nameOf = ({ labels }: Commit) => labels.find(({ kind }) => kind === 'stash')?.name;
    return commits.flatMap((stash, index) => {
      const name = nameOf(stash);
      if (name === undefined) return [];
      const next = commits.slice(index).find((commit) => nameOf(commit) === undefined);
      assert.deepEqual(stash.parents, [next?.hash]);
      return [`${name} on ${next?.subject}`];
    });
  };

  test('are on the commits that they were made on, with their files', async () => {
    await eventually(() => {
      assert.deepEqual(rows(), ['stash@{0} on Fix the total', 'stash@{1} on Add the search']);
    });

    const [last] = stashes();
    assert.ok(last);
    const compared = { repository, before: last.base, after: last.hash };
    page.ask({ type: 'compare', ...compared });
    await eventually(() => {
      const files = page.state.files?.files.map(({ status, path }) => `${status} ${path}`);
      assert.deepEqual(files, ['modified cart.js', 'untracked docs/été.md']);
    });

    // Git keeps the untracked file in another commit: it opens all the same.
    const names = { before: undefined, after: 'stash@{0}' };
    page.ask({ type: 'openDiff', ...compared, path: 'docs/été.md', names, pin: true });
    await eventually(() => {
      assert.equal(vscode.window.activeTextEditor?.document.getText(), '# Total\n');
      const { activeTab } = vscode.window.tabGroups.activeTabGroup;
      assert.equal(activeTab?.label, 'été.md (stash@{0})');
    });
  });

  test('take the changes and the message of the commit being written', async () => {
    await change({ 'cart.js': 'export const cart = null;\n', 'new.txt': 'New\n' });
    await showsFiles({ unstaged: 'cart.js', untracked: 'new.txt' });

    page.ask({ type: 'draft', repository, draft: { text: 'Empty the cart', amend: false } });
    page.ask({ type: 'stash', repository, message: 'Empty the cart', includeUntracked: false });
    await showsFiles({ untracked: 'new.txt' });
    await showsStashes('Empty the cart', 'Show the total: first try', 'WIP on feature/search');
    await eventually(() => assert.equal(page.draft.text, ''));
    // The extension empties it a moment after the stash is in the list.
    await eventually(() => assert.equal(project.repository.inputBox.value, ''));
    assert.match(await read('cart.js'), /cart\.length/);

    page.ask({ type: 'stash', repository, message: '', includeUntracked: true });
    await showsFiles({});
    await showsStashes(
      ...['WIP on main', 'Empty the cart', 'Show the total: first try', 'WIP on feature/search'],
    );
    await eventually(() => {
      const main = [0, 1, 2].map((index) => `stash@{${index}} on Fix the total`);
      assert.deepEqual(rows(), [...main, 'stash@{3} on Add the search']);
    });
    assert.equal(page.problem, undefined);
  });

  test('can have only the files that the user chose', async () => {
    await change({ 'cart.js': 'export const cart = null;\n', 'new.txt': 'New\n' });
    await project.run('mv', 'README.md', 'read me.md');
    await project.run('add', 'cart.js');
    await change({ 'cart.js': 'export const cart = 0;\n', 'other.txt': 'Other\n' });
    const files = { untracked: 'new.txt other.txt', unstaged: 'cart.js' };
    await showsFiles({ ...files, staged: 'cart.js read me.md' });

    const remarks = typeWith(undefined, 'Only this one', '');
    const put = (group: 'staged' | 'unstaged' | 'untracked', path: string) =>
      page.ask({ type: 'stashFiles', repository, group, paths: [path] });
    put('untracked', 'new.txt');
    await eventually(() => assert.equal(remarks.length, 1));
    await eventually(() => assert.equal(page.state.action, undefined));
    assert.equal(stashes().length, 2);

    put('untracked', 'new.txt');
    const before = ['Show the total: first try', 'WIP on feature/search'];
    await showsStashes('Only this one', ...before);
    await showsFiles({ ...files, untracked: 'other.txt', staged: 'cart.js read me.md' });
    // With all its changes, whichever list the user chose it in.
    put('unstaged', 'cart.js');
    await showsStashes('WIP on main', 'Only this one', ...before);
    await showsFiles({ untracked: 'other.txt', staged: 'read me.md' });

    act('popStash', 0);
    await showsFiles({ untracked: 'other.txt', unstaged: 'cart.js', staged: 'read me.md' });
    assert.equal(await read('cart.js'), 'export const cart = 0;\n');
    assert.equal(page.problem, undefined);
  });

  test('bring the changes back, and stay or go', async () => {
    act('applyStash', 0);
    await showsFiles({ unstaged: 'cart.js', untracked: 'docs/été.md' });
    assert.match(await read('cart.js'), /42/);
    assert.equal(stashes().length, 2);

    await project.run('reset', '--quiet', '--hard');
    await project.run('clean', '--quiet', '--force', '-d');
    await project.refresh();
    await showsFiles({});
    act('popStash', 0);
    await showsFiles({ unstaged: 'cart.js', untracked: 'docs/été.md' });
    await showsStashes('WIP on feature/search');
    assert.equal(page.problem, undefined);
  });

  test('only go for good when the user confirms', async () => {
    const questions = answerWith(undefined, 'Drop');
    act('dropStash', 1);
    await eventually(() => assert.equal(questions.length, 1));
    assert.match(questions[0] ?? '', /^Drop the stash “WIP on feature\/search: /);
    assert.equal(stashes().length, 2);

    act('dropStash', 1);
    // Only this one: without a number, the Git extension would drop them all.
    await showsStashes('Show the total: first try');
    await eventually(() => assert.deepEqual(rows(), ['stash@{0} on Fix the total']));
    assert.match(await project.run('stash', 'list'), /^stash@\{0\}: On main: [^\n]+$/);
  });

  test('give back a single file, even one that Git did not track', async () => {
    await change({ 'cart.js': '// Mine\n', 'taxes.txt': 'Mine\n' });
    page.ask({ type: 'stash', repository, message: 'Two files', includeUntracked: true });
    await showsFiles({});
    await eventually(() => assert.equal(stashes()[0]?.message, 'Two files'));
    const [stash] = stashes();
    assert.ok(stash);
    const compared = { repository, before: stash.base, after: stash.hash };
    page.ask({ type: 'restoreFile', ...compared, path: 'taxes.txt', name: 'stash@{0}' });
    await showsFiles({ untracked: 'taxes.txt' });
    assert.equal(await read('taxes.txt'), 'Mine\n');
    page.ask({ type: 'restoreFile', ...compared, path: 'cart.js', name: 'stash@{0}' });
    await showsFiles({ untracked: 'taxes.txt', unstaged: 'cart.js' });
    assert.equal(await read('cart.js'), '// Mine\n');
  });

  test('are still the right ones when others came in the meantime', async () => {
    const [, first] = stashes();
    assert.ok(first);
    // From a terminal: the page does not know yet that the numbers changed.
    await project.write('README.md', '# Another shop\n');
    await project.run('stash', 'push', '--quiet', '--message', 'From a terminal');
    answerWith('Drop');
    page.ask({ type: 'dropStash', repository, stash: first.hash });
    await showsStashes('From a terminal', 'Show the total: first try');

    page.ask({ type: 'popStash', repository, stash: first.hash });
    await eventually(() => assert.equal(page.problem?.reason, 'stashGone'));
    assert.equal(page.problem?.action, 'popStash');
    await showsStashes('From a terminal', 'Show the total: first try');
  });

  test('follow what the user does elsewhere', async () => {
    await project.run('stash', 'clear');
    await project.refresh();
    await showsStashes();
    await eventually(() => assert.deepEqual(rows(), []));
    assert.equal(page.state.history?.commits.length, 7);
  });

  test('stay when their changes are in conflict', async () => {
    await change({ 'cart.js': 'export const cart = null;\n' });
    await project.run('commit', '--quiet', '--all', '--message=Empty the cart');
    await project.refresh();
    const head = await project.run('rev-parse', 'HEAD');
    await eventually(() => assert.equal(page.shown?.commit, head));

    const notices = readNotices();
    act('popStash', 0);
    await showsFiles({ conflicts: 'cart.js', untracked: 'docs/été.md' });
    await eventually(() => assert.equal(notices.length, 1));
    assert.match(notices[0] ?? '', /in conflict.+The stash is still there/);
    const claude = pretendClaudeCode('2.1.358');
    page.ask({ type: 'resolveWithClaude', repository });
    await eventually(() =>
      assert.match(
        claude.prompts[0] ?? '',
        /^Changes from a stash are in conflict.+"main" has\.$/m,
      ),
    ).finally(() => claude.dispose());
    assert.equal(page.problem, undefined);
    assert.equal(stashes().length, 2);
  });

  test('never overwrite what the user did not commit', async () => {
    await change({ 'cart.js': 'export const cart = null;\n' });
    await showsFiles({ unstaged: 'cart.js' });
    act('popStash', 0);
    await eventually(() => assert.equal(page.problem?.reason, 'localChanges'));
    assert.equal(await read('cart.js'), 'export const cart = null;\n');
    assert.equal(stashes().length, 2);
  });

  test('have the changes that the user has not saved, if they agree', async () => {
    const file = vscode.Uri.file(join(project.directory, 'cart.js'));
    const document = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(document);
    await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), '// Not saved\n'));
    await change({ 'README.md': '# Another shop\n' });
    await showsFiles({ unstaged: 'README.md' });

    const questions = answerWith(undefined, 'Save and stash');
    const stash = () =>
      page.ask({ type: 'stash', repository, message: 'Try', includeUntracked: false });
    stash();
    await eventually(() => assert.equal(questions.length, 1));
    assert.equal(questions[0], '“cart.js” has unsaved changes. Save it before you stash?');
    stash();
    await showsFiles({});
    await showsStashes('Try', 'Show the total: first try', 'WIP on feature/search');
    assert.equal(
      await project.run('diff', '--name-only', 'stash@{0}^1', 'stash@{0}'),
      'README.md\ncart.js',
    );
  });
});
