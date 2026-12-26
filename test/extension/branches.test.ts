import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { FixtureName } from '../fixtures/repositories.ts';
import {
  answerWith,
  chooseWith,
  eventually,
  letUserAnswer,
  openProject,
  Page,
  readNotices,
  typeWith,
  type Project,
} from './tools.ts';

suite('From the menu', () => {
  let page: Page;
  let project: Project;
  let repository: string;

  /** Opens the tab on a repository. */
  async function open(name: FixtureName): Promise<void> {
    project = await openProject(name);
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await eventually(() => assert.ok(page.state.history));
  }

  teardown(async () => {
    letUserAnswer();
    page.close();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await project.close();
  });

  const hashOf = (revision: string) => project.run('rev-parse', `${revision}^{commit}`);
  /** The branches and the tags of the repository, or only those that start like this. */
  const refs = async (start = 'refs') =>
    (await project.run('for-each-ref', '--format=%(refname)', start)).split('\n').filter(Boolean);
  const isIdle = () =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.problem, undefined);
    });
  const asks = (questions: readonly string[], ...expected: string[]) =>
    eventually(() => assert.deepEqual(questions, expected));

  suite('a branch', () => {
    test('is merged into the current one', async () => {
      await open('merge');
      const ref = 'refs/heads/feature/search';
      page.ask({ type: 'merge', repository, ref });
      await eventually(() => {
        const last = page.state.history?.commits[0];
        assert.equal(last?.subject, "Merge branch 'feature/search'");
        assert.equal(last.parents.length, 2);
        assert.equal(page.shown?.commit, last.hash);
      });

      const notices = readNotices();
      page.ask({ type: 'merge', repository, ref });
      await asks(notices, '“main” already has all the commits of “feature/search”.');
      await isIdle();
    });

    test('is merged even when a tag has its name', async () => {
      await open('merge');
      await project.run('tag', 'feature/search', 'v1.0');
      page.ask({ type: 'merge', repository, ref: 'refs/heads/feature/search' });
      await eventually(async () => {
        assert.equal(await hashOf('main^2'), await hashOf('refs/heads/feature/search'));
      });
    });

    test('stops on conflicts, which the user can give up', async () => {
      await open('conflict');
      const before = await hashOf('main');
      page.ask({ type: 'merge', repository, ref: 'refs/remotes/origin/feature/discount' });
      const isMerging = () =>
        eventually(() => {
          assert.equal(page.shown?.operation, 'merge');
          assert.deepEqual(page.files, { conflicts: 'notes.txt price.js' });
          assert.match(page.draft.text, /^Merge remote-tracking branch/);
        });
      await isMerging();
      await isIdle();

      const questions = answerWith(undefined, 'Abort');
      page.ask({ type: 'abort', repository });
      await asks(questions, 'Abort the merge?');
      await isIdle();
      await isMerging();

      page.ask({ type: 'abort', repository });
      await eventually(() => {
        assert.equal(page.shown?.operation, undefined);
        assert.deepEqual(page.files, {});
        assert.equal(page.draft.text, '');
      });
      assert.equal(await hashOf('main'), before);
    });

    test('is not merged over what the user did not commit', async () => {
      await open('conflict');
      await project.write('price.js', 'export const price = 13;\n');
      await project.refresh();
      page.ask({ type: 'merge', repository, ref: 'refs/heads/feature/discount' });
      await eventually(() => {
        assert.equal(page.problem?.action, 'merge');
        assert.equal(page.problem.reason, 'localChanges');
      });
      assert.equal(page.shown?.operation, undefined);
    });

    test('goes once the user agrees, and twice when commits would be lost', async () => {
      await open('merge');
      const questions = answerWith(undefined, 'Delete');
      const exported = 'refs/heads/feature/export';
      page.ask({ type: 'deleteBranch', repository, ref: exported });
      await asks(questions, 'Delete the branch “feature/export”?');
      await isIdle();
      assert.ok((await refs()).includes(exported));
      page.ask({ type: 'deleteBranch', repository, ref: exported });
      await eventually(async () => assert.ok(!(await refs()).includes(exported)));
      assert.equal(questions.length, 2);

      // The remote has a copy of the other one: without it, its commit is nowhere else.
      await project.run('update-ref', '-d', 'refs/remotes/origin/feature/search');
      const lost = answerWith('Delete', undefined, 'Delete', 'Delete anyway');
      const search = 'refs/heads/feature/search';
      const both = [
        'Delete the branch “feature/search”?',
        '1 commit is only on “feature/search”. Delete it anyway?',
      ];
      page.ask({ type: 'deleteBranch', repository, ref: search });
      await asks(lost, ...both);
      await isIdle();
      assert.ok((await refs()).includes(search));
      page.ask({ type: 'deleteBranch', repository, ref: search });
      await asks(lost, ...both, ...both);
      await eventually(async () => assert.deepEqual(await refs('refs/heads'), ['refs/heads/main']));
      await eventually(() => {
        assert.deepEqual(
          page.state.branches?.all.filter(({ isRemote }) => !isRemote).map(({ name }) => name),
          ['main'],
        );
      });

      page.ask({ type: 'deleteBranch', repository, ref: search });
      await eventually(() => assert.equal(page.problem?.reason, 'refGone'));
    });
  });

  suite('a tag', () => {
    test('is created with or without a message', async () => {
      await open('merge');
      const commit = await hashOf('main~2');
      const remarks = typeWith(undefined, 'v2.0', undefined, 'my tag', '', 'v1.0', 'x');
      const create = () => page.ask({ type: 'createTag', repository, commit });
      // The user gives up at the first box, then at the second one.
      create();
      create();
      await eventually(() => assert.equal(remarks.length, 3));
      await isIdle();
      assert.deepEqual(await refs('refs/tags'), ['refs/tags/v1.0']);

      create();
      await eventually(() => {
        const labels = page.state.history?.commits.flatMap((each) => each.labels) ?? [];
        assert.ok(labels.some(({ kind, name }) => kind === 'tag' && name === 'my-tag'));
      });
      assert.deepEqual(remarks.slice(3), ['The tag will be named “my-tag”.', '']);
      assert.equal(await project.run('cat-file', '-t', 'my-tag'), 'commit');
      assert.equal(await hashOf('my-tag'), commit);

      // VS Code keeps the box open for a name that is taken, which the test cannot do.
      create();
      await eventually(() => assert.equal(page.problem?.action, 'createTag'));
      assert.equal(remarks[5], 'A tag named “v1.0” already exists.');

      typeWith('v2.0', 'Second version\n\nFaster');
      create();
      await eventually(async () => {
        const message = await project.run('tag', '--list', '--format=%(contents)', 'v2.0');
        assert.equal(message, 'Second version\n\nFaster');
      });
      assert.equal(await hashOf('v2.0'), commit);
    });

    test('goes to the remote that the user chooses, unless it has another one', async () => {
      await open('merge');
      const onRemote = async (): Promise<readonly string[]> =>
        (await project.run('ls-remote', '--tags', 'origin')).match(/refs\/tags\/\S+/g) ?? [];
      assert.deepEqual(await onRemote(), ['refs/tags/v1.0', 'refs/tags/v1.0^{}']);
      await project.run('tag', 'v2.0', 'main');
      await project.refresh();
      page.ask({ type: 'pushTag', repository, ref: 'refs/tags/v2.0' });
      await eventually(async () => assert.ok((await onRemote()).includes('refs/tags/v2.0')));
      await isIdle();

      await project.run('tag', '--force', 'v2.0', 'main~1');
      page.ask({ type: 'pushTag', repository, ref: 'refs/tags/v2.0' });
      await eventually(() => {
        assert.equal(page.problem?.action, 'pushTag');
        assert.equal(page.problem.reason, 'tagExists');
      });

      await project.run('remote', 'add', 'other', project.remote);
      await project.refresh();
      const lists = chooseWith(undefined);
      await eventually(() => assert.equal(project.repository.state.remotes.length, 2));
      page.ask({ type: 'pushTag', repository, ref: 'refs/tags/v2.0' });
      await eventually(() => assert.equal(lists.length, 1));
      await isIdle();
    });

    test('goes once the user agrees', async () => {
      await open('merge');
      const questions = answerWith(undefined, 'Delete');
      const remove = () => page.ask({ type: 'deleteTag', repository, ref: 'refs/tags/v1.0' });
      remove();
      await asks(questions, 'Delete the tag “v1.0”?');
      await isIdle();
      assert.deepEqual(await refs('refs/tags'), ['refs/tags/v1.0']);
      remove();
      await eventually(async () => assert.deepEqual(await refs('refs/tags'), []));
      assert.equal(questions.length, 2);
    });
  });
});
