import assert from 'node:assert/strict';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { git } from '../fixtures/repositories.ts';
import { answerWith, eventually, letUserAnswer, openProject, Page, type Project } from './tools.ts';

/** The branch `main` of the test repository has a merge, just before its last commit. */
suite('Commits', () => {
  let page: Page;
  let project: Project;
  let repository: string;

  setup(async () => {
    project = await openProject('merge');
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await eventually(() => assert.equal(page.state.history?.commits.length, 7));
  });

  teardown(async () => {
    letUserAnswer();
    page.close();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await project.close();
  });

  const hashOf = (revision: string) => project.run('rev-parse', `${revision}^{commit}`);

  test('appear as soon as they are made or received', async () => {
    const shows = (subject: string, ...labels: string[]) =>
      eventually(() => {
        const commit = page.state.history?.commits.find((each) => each.subject === subject);
        assert.deepEqual(
          commit?.labels.map(({ name }) => name),
          labels,
        );
      });
    await shows('Fix the total', 'main', 'origin/main');

    await project.write('new.txt', 'New\n');
    await project.refresh();
    await eventually(() => assert.deepEqual(page.files, { untracked: 'new.txt' }));
    const draft = { text: 'Add a file', amend: false };
    page.ask({ type: 'commit', repository, draft, all: true, push: false });
    await shows('Add a file', 'main');
    await shows('Fix the total', 'origin/main');

    await project.receive('other.txt', 'Other\n');
    page.ask({ type: 'fetch', repository });
    await shows('Change other.txt', 'origin/main');
    await shows('Fix the total');
  });

  test('come page after page, and all again when the tab comes back', async () => {
    const commits = Array.from(
      { length: 600 },
      (_, index) =>
        `commit refs/heads/long\ncommitter Ana <ana@example.com> ${index} +0000\ndata 5\nCount\n`,
    );
    await git(project.directory, ['fast-import', '--quiet'], commits.join(''));
    await project.refresh();
    const shows = (count: number, isComplete: boolean) =>
      eventually(() => {
        const { history } = page.state;
        assert.deepEqual([history?.commits.length, history?.isComplete], [count, isComplete]);
      });
    await shows(500, false);
    page.ask({ type: 'more', repository, from: 500 });
    await shows(607, true);

    page.ask({ type: 'ready' });
    await shows(607, false);
    page.ask({ type: 'more', repository, from: 607 });
    await shows(607, true);
  });

  test('are only those of a branch when the user chooses one', async () => {
    const shows = (count: number, shown: string | undefined, isLinked: boolean) =>
      eventually(() => {
        const { history, branches } = page.state;
        assert.equal(history?.commits.length, count);
        assert.equal(branches?.shown, shown);
        // The graph links the uncommitted changes to the current commit, if it is there.
        assert.equal(history.graph.rows[0]?.isUncommitted, isLinked);
      });
    await shows(7, undefined, true);
    assert.equal(page.state.history?.graph.width, 2);

    const branch = 'refs/heads/feature/export';
    page.ask({ type: 'filter', repository, branch });
    await shows(3, branch, false);
    page.ask({ type: 'filter', repository, branch: 'refs/heads/unknown' });
    await shows(7, undefined, true);
  });

  test('tell what they changed, and why', async () => {
    const merge = await hashOf('v1.0');
    page.ask({ type: 'inspect', repository, commit: await hashOf('main') });
    page.ask({ type: 'inspect', repository, commit: merge });
    await eventually(() => {
      assert.equal(page.state.details?.details.subject, "Merge branch 'feature/export'");
    });

    for (const [parent, file] of [
      ['v1.0^1', 'export.js'],
      ['v1.0^2', 'cart.js'],
    ] as const) {
      const before = await hashOf(parent);
      page.ask({ type: 'compare', repository, before, after: merge });
      await eventually(() => {
        assert.equal(page.state.files?.before, before);
        assert.deepEqual(
          page.state.files.files.map(({ path }) => path),
          [file],
        );
      });
    }

    // Nothing about the first commit: the user did not stay on it.
    const read = page.received.filter((message) => message.type === 'details');
    assert.deepEqual(
      read.map(({ details }) => details.hash),
      [merge],
    );
    assert.equal(page.state.commitFailure, undefined);
  });

  test('tell where two branches diverged, and which one is the base', async () => {
    const base = () => page.state.branches?.base;
    await eventually(() => assert.equal(base(), 'refs/remotes/origin/main'));
    const settings = vscode.workspace.getConfiguration('blaisediff');
    await settings.update('baseBranch', 'feature/search', vscode.ConfigurationTarget.Global);
    try {
      await eventually(() => assert.equal(base(), 'refs/heads/feature/search'));
    } finally {
      await settings.update('baseBranch', undefined, vscode.ConfigurationTarget.Global);
    }

    const [one, other] = [await hashOf('main'), await hashOf('feature/search')];
    page.ask({ type: 'findFork', repository, one, other });
    const fork = await hashOf('v1.0');
    await eventually(() => assert.equal(page.state.fork?.fork, fork));
  });

  test('tell why Git cannot read them', async () => {
    const commit = '1'.repeat(40);
    page.ask({ type: 'inspect', repository, commit });
    await eventually(() => {
      assert.equal(page.state.commitFailure?.reason, `fatal: bad object ${commit}`);
      assert.equal(page.state.commitFailure.commit, commit);
    });
  });

  suite('in the editor', () => {
    /** The tab next to the one of BlaiseDiff. */
    const neighbour = () => vscode.window.tabGroups.all[1]?.activeTab;

    const read = async (uri: vscode.Uri) =>
      (await vscode.workspace.openTextDocument(uri)).getText();

    /** Checks the name of the tab and what it shows: two versions of a file, or a single one. */
    const opens = (label: string, ...texts: string[]) =>
      eventually(async () => {
        const tab = neighbour();
        const input = tab?.input;
        assert.equal(tab?.label, label);
        if (input instanceof vscode.TabInputTextDiff) {
          assert.deepEqual([await read(input.original), await read(input.modified)], texts);
        } else {
          assert.ok(input instanceof vscode.TabInputText);
          assert.deepEqual([await read(input.uri)], texts);
        }
      });

    async function ask(path: string, { pin = false } = {}): Promise<string> {
      const [before, after] = [await hashOf('main~1'), await hashOf('main')];
      const names = { before: undefined, after: after.slice(0, 7) };
      page.ask({ type: 'openDiff', repository, before, after, path, names, pin });
      return names.after;
    }

    const cart = 'export const cart = [];\n';
    const [before, after] = ['0', 'cart.length'].map(
      (total) => `${cart}export const total = () => ${total};\n`,
    ) as [string, string];

    test('show what they changed in a file', async () => {
      const commit = await ask('cart.js');
      await opens(`cart.js (${commit})`, before, after);
      assert.equal(neighbour()?.isPreview, true);

      await ask('cart.js', { pin: true });
      await eventually(() => assert.equal(neighbour()?.isPreview, false));
      assert.equal(vscode.window.tabGroups.all[1]?.tabs.length, 1);
    });

    test('show the only version of a file that has no other', async () => {
      await project.write('new.txt', 'New\n');
      await project.run('add', 'new.txt');
      await project.run('rm', '--quiet', 'cart.js');
      await project.run('commit', '--quiet', '--message=Start again');

      const commit = await ask('new.txt');
      await opens(`new.txt (${commit})`, 'New\n');
      await ask('cart.js');
      await opens(`cart.js (Deleted in ${commit})`, after);
    });

    test('show a file that moved, and the commit of a submodule', async () => {
      await project.run('mv', 'cart.js', 'total.js');
      const library = await hashOf('v1.0');
      await project.run('update-index', '--add', '--cacheinfo', `160000,${library},lib`);
      await project.run('commit', '--quiet', '--message=Move the cart');

      const commit = await ask('total.js');
      await opens(`total.js (${commit})`, after, after);
      await ask('lib');
      await opens(`lib (${commit})`, `Subproject commit ${library}\n`);
    });

    test('show the files on the disk, that the user can change', async () => {
      await project.write('cart.js', 'export const cart = [1];\n');
      const before = await hashOf('main');
      const names = { before: 'main', after: 'Working tree' };
      const compared = { repository, before, after: 'workingTree' };
      page.ask({ type: 'compare', ...compared });
      await eventually(() => assert.equal(page.state.files?.files[0]?.path, 'cart.js'));
      page.ask({ type: 'openDiff', ...compared, path: 'cart.js', names, pin: false });
      await opens('cart.js (main ↔ Working tree)', after, 'export const cart = [1];\n');
      const { modified } = neighbour()?.input as vscode.TabInputTextDiff;
      assert.equal(modified.scheme, 'file');
    });

    test('show all that they changed at once', async () => {
      const title = '5148494 Fix the total';
      const compared = { repository, before: await hashOf('main~1'), after: await hashOf('main') };
      page.ask({ type: 'openAll', ...compared, title });
      await eventually(() => assert.match(neighbour()?.label ?? '', new RegExp(`^${title}`)));
    });

    test('do not show hundreds of files without asking', async () => {
      const files = Array.from(
        { length: 501 },
        (_, index) => `M 100644 inline file${index}.txt\ndata 4\nNew\n`,
      );
      const commit =
        'commit refs/heads/many\ncommitter Ana <ana@example.com> 0 +0000\ndata 4\nMany\n';
      await git(project.directory, ['fast-import', '--quiet'], commit + files.join(''));

      const questions = answerWith(undefined);
      const after = await hashOf('many');
      page.ask({ type: 'openAll', repository, before: undefined, after, title: 'Many' });
      await eventually(() => assert.deepEqual(questions, ['Open 501 files at once?']));
      assert.equal(neighbour(), undefined);
    });

    test('cannot be changed, nor made up', async () => {
      await ask('cart.js');
      await eventually(() => assert.ok(neighbour()?.input instanceof vscode.TabInputTextDiff));
      const { modified } = neighbour()?.input as vscode.TabInputTextDiff;
      assert.equal(vscode.workspace.fs.isWritableFileSystem(modified.scheme), false);
      await assert.rejects(async () => vscode.workspace.fs.writeFile(modified, Buffer.from('')));

      const hash = '1'.repeat(40);
      for (const query of [
        { hash, repository },
        { hash, repository: vscode.Uri.file(join(project.directory, 'elsewhere')).toString() },
        { hash: 'main:cart.js', repository },
        {},
      ]) {
        const address = modified.with({ query: JSON.stringify(query) });
        await assert.rejects(async () => vscode.workspace.fs.readFile(address), {
          code: 'FileNotFound',
        });
      }
    });
  });
});
