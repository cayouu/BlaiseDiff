import assert from 'node:assert/strict';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { Search } from '../../src/protocol.ts';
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

/** The branch `main` of the test repository has a merge, just before its last commit. */
suite('What the user looks for', () => {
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
    await project.close();
  });

  const hashOf = (revision: string) => project.run('rev-parse', `${revision}^{commit}`);
  const fileOf = (path: string) => vscode.Uri.file(join(project.directory, path));

  /** Checks the commits that the page has, and what it knows that they are. */
  const shows = (search: Partial<Search> | undefined, ...subjects: string[]) =>
    eventually(() => {
      const { history } = page.state;
      assert.equal(history?.repository, repository);
      assert.deepEqual(
        history.commits.map(({ subject }) => subject),
        subjects,
      );
      // A message loses on its way what has no value.
      assert.deepEqual(history.search, search && { text: '', ...search });
      // Nothing stays in progress.
      assert.equal(page.state.reading, undefined);
    });

  const look = (search: Partial<Search>) =>
    page.ask({
      type: 'search',
      repository,
      text: '',
      author: undefined,
      path: undefined,
      lines: undefined,
      ...search,
    });

  const showsHead = (branch: string | undefined, commit: string) =>
    eventually(() => {
      assert.equal(page.shown?.branch, branch);
      assert.equal(page.shown?.commit, commit);
    });

  const all = [
    ...['Fix the total', 'Add the search', "Merge branch 'feature/export'", 'Compute the total'],
    ...['Add the export', 'Add the cart', 'Start the project'],
  ];

  test('are the only commits of the list, without the lines of the graph', async () => {
    look({ text: 'TOTAL' });
    await shows({ text: 'TOTAL' }, 'Fix the total', 'Compute the total');
    const { graph } = page.state.history ?? {};
    assert.equal(graph?.width, 1);
    assert.deepEqual(
      graph.rows.map(({ above, to, isUncommitted }) => [above, to, isUncommitted]),
      Array.from({ length: 3 }, () => [[], [], false]),
    );
    assert.ok(page.received.some(({ type }) => type === 'reading'));

    look({ author: 'Luc' });
    await shows({ author: 'Luc' }, 'Add the search', 'Add the export');
    look({ path: 'cart.js', text: 'total' });
    await shows({ path: 'cart.js', text: 'total' }, 'Fix the total', 'Compute the total');
    look({ text: await hashOf('v1.0') });
    await shows({ text: await hashOf('v1.0') }, "Merge branch 'feature/export'");

    // They stay the only ones when a branch moves, and when the tab comes back.
    await project.run('branch', '--quiet', 'next', 'v1.0');
    await project.refresh();
    await eventually(() => {
      const [commit] = page.state.history?.commits ?? [];
      assert.deepEqual(commit?.labels.map(({ name }) => name).sort(), ['next', 'v1.0']);
    });
    page.ask({ type: 'ready' });
    await shows({ text: await hashOf('v1.0') }, "Merge branch 'feature/export'");

    look({});
    await shows(undefined, ...all);
    assert.equal(page.state.history?.graph.width, 2);
  });

  test('can be the history of a file, asked from VS Code', async () => {
    const command = 'blaisediff.showFileHistory';
    await vscode.commands.executeCommand(command, fileOf('cart.js'));
    await shows({ path: 'cart.js' }, 'Fix the total', 'Compute the total', 'Add the cart');

    // From another repository: the page goes to the one of the file.
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.toString() ?? '';
    page.ask({ type: 'show', repository: workspace });
    await eventually(() => {
      assert.equal(page.shown?.id, workspace);
      assert.equal(page.state.history?.repository, workspace);
      assert.equal(page.state.history.search, undefined);
    });
    await vscode.commands.executeCommand(command, fileOf('export.js'));
    await eventually(() => assert.equal(page.shown?.id, repository));
    await shows({ path: 'export.js' }, 'Add the export');

    // A folder has the commits of its files: here, the whole repository.
    await vscode.commands.executeCommand(command, fileOf(''));
    await shows(undefined, ...all);

    const notices = readNotices();
    await vscode.commands.executeCommand(command, vscode.Uri.file(join(project.directory, '..')));
    await vscode.commands.executeCommand(command);
    assert.deepEqual(notices, Array(2).fill('This file is not in a Git repository that is open.'));
    await shows(undefined, ...all);
  });

  test('never reach Git as something else than words or a file', async () => {
    for (const text of ['--all', '--output=stolen.txt', '$(touch stolen.txt)', '-n1']) {
      look({ text });
      await shows({ text });
    }
    for (const path of ['--all', ':(glob)**', '*.js', '-n1']) {
      look({ path });
      await shows({ path });
    }
    assert.equal(page.state.historyFailure, undefined);

    // Git itself refuses a file that is outside the repository.
    look({ path: '../repository/cart.js' });
    await eventually(() => {
      assert.equal(page.state.historyFailure?.repository, repository);
      assert.equal(page.state.reading, undefined);
    });
    look({});
    await shows(undefined, ...all);
    assert.equal(page.state.historyFailure, undefined);
    assert.deepEqual(await project.run('status', '--porcelain'), '');
  });

  suite('from a commit', () => {
    test('the user checks out the branch that is there', async () => {
      const commit = await hashOf('feature/export');
      page.ask({ type: 'checkout', repository, commit });
      await showsHead('feature/export', commit);
      assert.equal(page.problem, undefined);
    });

    test('the user chooses among the branches that are there', async () => {
      const commit = await hashOf('feature/export');
      await project.run('branch', '--quiet', 'other', 'feature/export');
      const lists = chooseWith(undefined, 'other');
      const offered = [
        ...['feature/export: Branch', 'other: Branch'],
        `Commit ${commit.slice(0, 7)}: Without a branch: HEAD is detached`,
      ];

      // The user gives up.
      page.ask({ type: 'checkout', repository, commit });
      await eventually(() => assert.deepEqual(lists, [offered]));
      await eventually(() => assert.equal(page.state.action, undefined));
      await showsHead('main', await hashOf('main'));

      page.ask({ type: 'checkout', repository, commit });
      await showsHead('other', commit);
      assert.deepEqual(lists, [offered, offered]);
    });

    test('the user gets a branch that follows the one of the remote', async () => {
      const commit = await hashOf('feature/search');
      await project.run('branch', '--quiet', '-D', 'feature/search');
      await project.refresh();
      page.ask({ type: 'checkout', repository, commit });
      await showsHead('feature/search', commit);
      await eventually(() => {
        assert.deepEqual(page.shown?.upstream, {
          name: 'origin/feature/search',
          ahead: 0,
          behind: 0,
        });
      });
    });

    test('the user goes to a branch by its name, even when others are there', async () => {
      const [main, exported] = [await hashOf('main'), await hashOf('feature/export')];
      await project.run('branch', '--quiet', 'other', 'feature/export');
      const notices = readNotices();
      const go = (branch: string) => page.ask({ type: 'checkoutBranch', repository, branch });
      go('refs/heads/other');
      await showsHead('other', exported);

      // The local branch of a remote one, with a word when it is elsewhere.
      go('refs/remotes/origin/feature/export');
      await showsHead('feature/export', exported);
      assert.deepEqual(notices, []);
      await project.run('branch', '--quiet', '--force', 'other', 'main');
      await project.run('update-ref', 'refs/remotes/origin/other', 'main~1');
      go('refs/remotes/origin/other');
      await showsHead('other', main);
      await eventually(() => {
        assert.deepEqual(notices, [
          'You are on your branch “other”, which is not on the same commit as origin/other.',
        ]);
      });

      await project.run('branch', '--quiet', '-D', 'feature/search');
      go('refs/remotes/origin/feature/search');
      await showsHead('feature/search', await hashOf('origin/feature/search'));
      await eventually(() => {
        assert.equal(page.shown?.upstream?.name, 'origin/feature/search');
      });
      assert.equal(page.problem, undefined);

      go('refs/heads/unknown');
      await eventually(() => assert.equal(page.problem?.reason, 'refGone'));
    });

    test('the user detaches HEAD, once they know what it means', async () => {
      const commit = await hashOf('main~2');
      const questions = answerWith(undefined, 'Checkout');
      const question = `Check out the commit ${commit.slice(0, 7)}, which has no branch?`;

      page.ask({ type: 'checkout', repository, commit });
      await eventually(() => assert.deepEqual(questions, [question]));
      await eventually(() => assert.equal(page.state.action, undefined));
      await showsHead('main', await hashOf('main'));

      page.ask({ type: 'checkout', repository, commit });
      await showsHead(undefined, commit);
      assert.deepEqual(questions, [question, question]);

      // Nothing to do where HEAD already is.
      const notices = readNotices();
      page.ask({ type: 'checkout', repository, commit });
      await eventually(() => assert.deepEqual(notices, ['You are already on this commit']));
      assert.equal(questions.length, 2);
    });

    test('the user is told why the checkout fails', async () => {
      await project.write('cart.js', 'export const cart = [1];\n');
      await project.refresh();
      page.ask({ type: 'checkout', repository, commit: await hashOf('feature/export') });
      await eventually(() => {
        assert.equal(page.problem?.action, 'checkout');
        assert.match(page.problem.details, /cart\.js/);
      });
      await showsHead('main', await hashOf('main'));
    });

    test('the user creates a branch, whose name they type in VS Code', async () => {
      const commit = await hashOf('main~2');
      const remarks = typeWith(undefined, 'main', 'my new branch', 'bad..name');

      // The user gives up, then types the name of a branch that exists: VS Code keeps the box
      // open, which the test cannot do.
      page.ask({ type: 'createBranch', repository, commit });
      await eventually(() => assert.deepEqual(remarks, ['']));
      await eventually(() => assert.equal(page.state.action, undefined));
      await showsHead('main', await hashOf('main'));
      page.ask({ type: 'createBranch', repository, commit });
      await eventually(() => {
        assert.deepEqual(remarks.slice(1), ['A branch named “main” already exists.']);
        assert.equal(page.problem?.action, 'createBranch');
      });
      page.ask({ type: 'closeProblem' });

      page.ask({ type: 'createBranch', repository, commit });
      await showsHead('my-new-branch', commit);
      assert.equal(remarks[2], 'The branch will be named “my-new-branch”.');
      assert.equal(page.problem, undefined);

      // Git refuses some names.
      page.ask({ type: 'createBranch', repository, commit: await hashOf('main') });
      await eventually(() => assert.equal(page.problem?.action, 'createBranch'));
      await showsHead('my-new-branch', commit);
    });

    test('the user copies its hash', async () => {
      const kept = await vscode.env.clipboard.readText();
      try {
        const commit = await hashOf('main~1');
        page.ask({ type: 'copy', repository, commit });
        await eventually(async () => assert.equal(await vscode.env.clipboard.readText(), commit));

        // Only the name of a branch or of a tag that is there.
        page.ask({ type: 'copyName', repository, ref: 'refs/heads/unknown' });
        page.ask({ type: 'copyName', repository, ref: 'refs/remotes/origin/feature/export' });
        await eventually(async () => {
          assert.equal(await vscode.env.clipboard.readText(), 'origin/feature/export');
        });
      } finally {
        await vscode.env.clipboard.writeText(kept);
      }
    });
  });

  test('have their details beside them or below, as the user wants', async () => {
    const position = () => page.state.settings.details;
    assert.equal(position(), 'beside');
    const settings = vscode.workspace.getConfiguration('blaisediff');
    await settings.update('detailsPosition', 'below', vscode.ConfigurationTarget.Global);
    try {
      await eventually(() => assert.equal(position(), 'below'));
      // And when the tab comes back.
      page.close();
      page = await Page.open();
      await eventually(() => assert.equal(position(), 'below'));
    } finally {
      await settings.update('detailsPosition', undefined, vscode.ConfigurationTarget.Global);
    }
    await eventually(() => assert.equal(position(), 'beside'));
  });
});
