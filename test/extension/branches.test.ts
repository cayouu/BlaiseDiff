import assert from 'node:assert/strict';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { FixtureName } from '../fixtures/repositories.ts';
import {
  answerWith,
  chooseWith,
  eventually,
  fillBoxes,
  letUserAnswer,
  openProject,
  Page,
  readNotices,
  tickWith,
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

  suite('the merged branches', () => {
    /** Makes a branch, and gives its changes to `main` as a single commit. */
    async function squash(name: string): Promise<string> {
      await project.run('checkout', '--quiet', '-b', name);
      for (const text of ['One\n', 'One\nTwo\n']) {
        await project.write(`${name}.txt`, text);
        await project.run('add', '--all');
        await project.run('commit', '--quiet', `--message=Work on ${name}`);
      }
      await project.run('checkout', '--quiet', 'main');
      await project.run('merge', '--quiet', '--squash', name);
      await project.run('commit', '--quiet', `--message=Add ${name}`);
      await project.run('push', '--quiet');
      return (await hashOf('main')).slice(0, 7);
    }

    const locals = () => refs('refs/heads');
    const all = ['export', 'search'].map((name) => `refs/heads/feature/${name}`);
    const main = 'refs/heads/main';

    test('go all at once, and only those that the user ticks', async () => {
      await open('merge');
      await project.run('branch', 'old', 'main~1');
      const lists = tickWith(undefined, [], ['feature/export', 'old']);
      const offered = ['feature/export: Merged', 'old: Merged'];
      // Neither the one that is not merged, nor the base.
      page.ask({ type: 'cleanUp', repository });
      await eventually(() =>
        assert.deepEqual(
          lists.map((list) => list.sort()),
          [offered],
        ),
      );
      await isIdle();
      page.ask({ type: 'cleanUp', repository });
      await eventually(() => assert.equal(lists.length, 2));
      await isIdle();
      assert.deepEqual(await locals(), [...all, main, 'refs/heads/old']);

      const questions = answerWith();
      page.ask({ type: 'cleanUp', repository });
      await eventually(async () => assert.deepEqual(await locals(), [all[1], main]));
      await isIdle();
      // Another branch has all their commits: there is nothing to say.
      assert.deepEqual(questions, []);
      await eventually(() => {
        const shown = page.state.branches?.all.filter(({ isRemote }) => !isRemote);
        assert.deepEqual(
          shown?.map(({ ref }) => ref),
          [all[1], main],
        );
      });
      assert.ok((await refs('refs/remotes')).includes('refs/remotes/origin/feature/export'));
    });

    test('go once the user agrees when the others have their changes, not their commits', async () => {
      await open('merge');
      const commit = await squash('taxes');
      const lists = tickWith(['taxes'], ['taxes']);
      const questions = answerWith(undefined, 'Delete');
      page.ask({ type: 'cleanUp', repository });
      await asks(questions, 'Delete 1 branch?');
      assert.ok(lists[0]?.includes(`taxes: Merged as a single commit, ${commit}`));
      await isIdle();
      assert.ok((await locals()).includes('refs/heads/taxes'));
      page.ask({ type: 'cleanUp', repository });
      await eventually(async () => assert.deepEqual(await locals(), [...all, main]));
    });

    test('stay when they get something new while the user is choosing', async () => {
      await open('merge');
      await squash('taxes');
      tickWith(['taxes', 'feature/export']);
      const asked: string[] = [];
      Object.assign(vscode.window, {
        async showWarningMessage(question: string) {
          asked.push(question);
          await project.run('branch', '--force', 'taxes', 'feature/search');
          return 'Delete';
        },
      });
      page.ask({ type: 'cleanUp', repository });
      await eventually(async () =>
        assert.deepEqual(await locals(), [all[1], main, 'refs/heads/taxes']),
      );
      assert.deepEqual(asked, ['Delete 2 branches?']);
    });

    test('are none, and the list closes by itself', async () => {
      await open('merge');
      await project.run('branch', '--quiet', '-D', 'feature/export');
      const notices = readNotices();
      // The real list of VS Code.
      page.ask({ type: 'cleanUp', repository });
      await asks(
        notices,
        'No other branch is merged into “main”, as far as your last fetch knows.',
      );
      await isIdle();
    });
  });

  suite('a branch of the remote', () => {
    const search = 'refs/remotes/origin/feature/search';
    const question = 'Delete the branch “feature/search” on “origin”?';
    const agree = 'Delete for everyone';
    const remove = (ref = search) => page.ask({ type: 'deleteRemoteBranch', repository, ref });
    const onRemote = async () =>
      (await project.run('--git-dir', project.remote, 'branch', '--format=%(refname:short)'))
        .split('\n')
        .join(' ');
    const fails = (reason: string) =>
      eventually(() => {
        assert.equal(page.problem?.action, 'deleteRemoteBranch');
        assert.equal(page.problem.reason, reason);
      });
    /** Answers the questions. Returns each one, with the last paragraph of what it says. */
    const answer = (...answers: (() => string | undefined | Promise<string>)[]) => {
      const asked: string[][] = [];
      Object.assign(vscode.window, {
        showWarningMessage(text: string, { detail = '' }: vscode.MessageOptions) {
          asked.push([text, detail.split('\n\n').at(-1) ?? '']);
          return Promise.resolve(answers.shift()?.());
        },
      });
      return asked;
    };
    const kept = 'You will lose no commit: another branch or a tag has them all.';
    const lost = /^1 commit will no longer be on any branch or tag/;

    test('goes for everyone once the user agrees, and the local one stays', async () => {
      await open('merge');
      await project.run('switch', '--quiet', 'feature/search');
      await project.run('branch', '--quiet', '--set-upstream-to=origin/feature/search');
      await project.refresh();
      await eventually(() => assert.equal(page.shown?.upstream?.name, 'origin/feature/search'));
      const asked = answer(
        () => undefined,
        () => agree,
      );
      remove();
      await eventually(() => assert.deepEqual(asked, [[question, kept]]));
      await isIdle();
      assert.equal(await onRemote(), 'feature/export feature/search main');

      remove();
      await eventually(async () => assert.equal(await onRemote(), 'feature/export main'));
      await isIdle();
      assert.ok((await refs()).includes('refs/heads/feature/search'));
      await eventually(() => {
        const names = page.state.branches?.all.map(({ name }) => name) ?? [];
        assert.ok(names.includes('feature/search'));
        assert.ok(!names.includes('origin/feature/search'));
        // The user can publish the branch again.
        assert.equal(page.shown?.branch, 'feature/search');
        assert.equal(page.shown.upstream, undefined);
      });
    });

    test('keeps the commits that came while the user was reading', async () => {
      await open('merge');
      await project.receive('one.js', '// One\n', 'feature/search');
      const asked = answer(
        async () => {
          await project.receive('two.js', '// Two\n', 'feature/search');
          return agree;
        },
        async () => {
          await project.receive('three.js', '// Three\n', 'feature/search');
          // VS Code can do it by itself: Git then knows this commit, but the user does not.
          await project.run('fetch', '--quiet');
          return agree;
        },
        () => agree,
      );
      remove();
      await fails('overtaken');
      // BlaiseDiff looked for the first commit before it asked.
      assert.match(asked[0]?.[1] ?? '', lost);
      remove();
      await eventually(() => assert.equal(asked.length, 2));
      await fails('overtaken');
      assert.match(asked[1]?.[1] ?? '', /^2 commits will no longer be/);
      assert.equal(await onRemote(), 'feature/export feature/search main');

      remove();
      await eventually(async () => assert.equal(await onRemote(), 'feature/export main'));
      assert.match(asked[2]?.[1] ?? '', /^3 commits will no longer be/);
    });

    test('stays when the others are merged into it, or when the remote refuses', async () => {
      await open('merge');
      const asked = answer(() => agree);
      remove('refs/remotes/origin/main');
      await fails('baseBranch');
      assert.deepEqual(asked, []);

      await project.run('--git-dir', project.remote, 'config', 'receive.denyDeletes', 'true');
      remove();
      await fails('refused');
      assert.equal(await onRemote(), 'feature/export feature/search main');
      await project.run('--git-dir', project.remote, 'config', 'receive.denyDeletes', 'false');
    });

    test('leaves the repository when the remote no longer has it', async () => {
      await open('merge');
      await project.run('--git-dir', project.remote, 'branch', '-D', 'feature/search');
      const asked = answer(
        () => undefined,
        () => 'Remove',
      );
      const gone =
        '“origin” does not have the branch “feature/search”. Remove “origin/feature/search” from your repository?';
      remove();
      await eventually(() => assert.deepEqual(asked, [[gone, kept]]));
      await isIdle();
      assert.ok((await refs()).includes(search));
      remove();
      await eventually(async () => assert.ok(!(await refs()).includes(search)));
      await isIdle();
      assert.ok((await refs()).includes('refs/heads/feature/search'));

      remove();
      await fails('refGone');
    });
  });

  suite('the name of a branch', () => {
    const search = 'refs/heads/feature/search';
    const rename = (ref: string) => page.ask({ type: 'renameBranch', repository, ref });
    const names = () => refs('refs/heads').then((all) => all.map((ref) => ref.slice(11)).join(' '));
    const isNamed = (expected: string) =>
      eventually(async () => assert.equal(await names(), expected));
    /** The boxes that the extension opens, which receive these texts. */
    const boxes = (...texts: (string | undefined)[]) => {
      const opened: string[] = [];
      fillBoxes(texts, ({ prompt, value, remark }) =>
        opened.push([prompt, value, remark].filter(Boolean).join(' | ')),
      );
      return opened;
    };

    test('is the one that the user types, unless another branch has it', async () => {
      await open('merge');
      const commit = await hashOf(search);
      const opened = boxes(undefined, 'feature/search', 'my search', 'main');
      const box = 'New name of “feature/search” | feature/search';
      // The user gives up, then keeps the name.
      rename(search);
      rename(search);
      await eventually(() => assert.deepEqual(opened, [box, box]));
      await isIdle();
      assert.equal(await names(), 'feature/export feature/search main');

      rename(search);
      await isNamed('feature/export main my-search');
      assert.equal(opened[2], `${box} | The branch will be named “my-search”.`);
      assert.equal(await hashOf('my-search'), commit);
      await eventually(() => {
        const labels = page.state.history?.commits.flatMap((each) => each.labels) ?? [];
        assert.ok(labels.some(({ kind, name }) => kind === 'branch' && name === 'my-search'));
      });
      await isIdle();

      // VS Code keeps the box open for a name that is taken, which the test cannot do.
      rename('refs/heads/my-search');
      await eventually(() => assert.equal(page.problem?.action, 'renameBranch'));
      assert.match(opened[3] ?? '', /A branch named “main” already exists\.$/);
      assert.equal(await names(), 'feature/export main my-search');
      rename(search);
      await eventually(() => assert.equal(page.problem?.reason, 'refGone'));
    });

    test('changes for the one that the others are merged into once the user agrees', async () => {
      await open('merge');
      const opened = boxes('trunk', 'trunk');
      const questions = answerWith(undefined, 'Rename');
      const main = 'refs/heads/main';
      const question = 'Rename “main”, which the others are merged into, to “trunk”?';
      rename(main);
      await asks(questions, question);
      await isIdle();
      assert.equal(page.shown?.branch, 'main');
      assert.deepEqual(opened, [
        'New name of “main”. The remote keeps “origin/main”, and your pushes still go there. | main',
      ]);

      rename(main);
      await asks(questions, question, question);
      await eventually(() => {
        assert.equal(page.shown?.branch, 'trunk');
        assert.equal(page.shown.upstream?.name, 'origin/main');
      });

      // As the box said.
      await project.write('README.md', '# The shop\n');
      await project.run('commit', '--quiet', '--all', '--message=Mine');
      await project.refresh();
      await eventually(() => assert.equal(page.shown?.upstream?.ahead, 1));
      page.ask({ type: 'push', repository });
      await eventually(() => assert.equal(page.shown?.upstream?.ahead, 0));
      await isIdle();
      const remote = ['--git-dir', project.remote];
      assert.equal(await project.run(...remote, 'log', '-1', '--format=%s', 'main'), 'Mine');
      assert.equal(await project.run(...remote, 'branch', '--list', 'trunk'), '');
    });

    test('can change by its case alone', async () => {
      await open('merge');
      answerWith('Rename');
      const opened = boxes('Main', 'feature/Search', 'Feature/Search');
      rename('refs/heads/main');
      await eventually(() => assert.equal(page.shown?.branch, 'Main'));
      rename(search);
      await isNamed('Main feature/Search feature/export');

      // Where the files ignore case, Git would put it in the folder of the other one all the same.
      rename('refs/heads/feature/Search');
      await eventually(() => assert.equal(opened.length, 3));
      await isIdle();
      const [names, remark] =
        process.platform === 'linux'
          ? ['Feature/Search Main feature/export', /Search$/]
          : ['Main feature/Search feature/export', /The branch will be named “feature\/Search”\.$/];
      await isNamed(names);
      assert.match(opened[2] ?? '', remark);
    });

    test('changes in the other folder where the user works on it', async () => {
      await open('merge');
      const tree = join(project.directory, '..', 'repository-tree');
      await project.run('worktree', 'add', '--quiet', tree, 'feature/search');
      boxes('feature/find');
      rename(search);
      await isNamed('feature/export feature/find main');
      await isIdle();
      assert.equal(await project.run('-C', tree, 'branch', '--show-current'), 'feature/find');
    });

    test('changes without bringing back the branches that the user does not want', async () => {
      await open('merge');
      page.ask({ type: 'filter', repository, branch: search });
      const isAlone = (ref: string) =>
        eventually(() => {
          assert.equal(page.state.branches?.shown, ref);
          assert.equal(page.state.history?.commits[0]?.subject, 'Add the search');
        });
      await isAlone(search);
      const count = page.state.history?.commits.length;
      const { length } = page.received;
      // Git refuses the first name.
      boxes('a..b', 'feature/find');
      rename(search);
      await eventually(() => assert.equal(page.problem?.action, 'renameBranch'));
      rename(search);
      await isAlone('refs/heads/feature/find');
      await isIdle();
      const sent = page.received.slice(length);
      const counts = sent.flatMap((each) => (each.type === 'history' ? [each.commits.length] : []));
      assert.deepEqual(new Set(counts), new Set([count]));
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
