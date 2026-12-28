import assert from 'node:assert/strict';
import { chmod, rm } from 'node:fs/promises';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { FixtureName } from '../fixtures/repositories.ts';
import {
  answerWith,
  chooseWith,
  eventually,
  letUserAnswer,
  openProject,
  Page,
  pretendClaudeCode,
  readNotices,
  type Project,
} from './tools.ts';

suite('A commit applied again', () => {
  let page: Page;
  let project: Project;
  let repository: string;

  async function open(name: FixtureName = 'series'): Promise<void> {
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
  const [stock, discount, currency] = [2, 1, 0].map((back) => `origin/feature/shop~${back}`) as [
    string,
    string,
    string,
  ];
  const ask = (type: 'resume' | 'skip' | 'abort') => page.ask({ type, repository });
  const pick = async (one: string, other?: string) =>
    page.ask({
      type: 'cherryPick',
      repository,
      commit: await hashOf(one),
      other: other === undefined ? undefined : await hashOf(other),
    });
  const change = async (path: string, content: string) => {
    await project.write(path, content);
    await project.refresh();
  };

  /** Waits for the last commits of the branch, the last one first, with nothing in progress. */
  const has = (...subjects: string[]) =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.problem, undefined);
      assert.equal(page.shown?.operation, undefined);
      const commits = page.state.history?.commits ?? [];
      const last = commits.findIndex(({ hash }) => hash === page.shown?.commit);
      assert.deepEqual(
        commits.slice(last, last + subjects.length).map(({ subject }) => subject),
        subjects,
      );
    });
  /** Waits for the operation to stop on a commit. */
  const stopsOn = (operation: string, subject: string | undefined, left: number) =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.shown?.operation, operation);
      assert.equal(page.shown.progress?.commit?.subject, subject);
      assert.equal(page.shown.progress?.left, left);
    });
  const fails = (action: string, reason?: string) =>
    eventually(() => {
      assert.equal(page.problem?.action, action);
      assert.equal(page.problem.reason, reason);
    });
  const resolve = async () => {
    await change('price.js', 'export const price = 9;\n');
    page.ask({ type: 'stage', repository, group: 'conflicts', paths: ['price.js'] });
    await eventually(() => assert.deepEqual(page.files, { staged: 'price.js' }));
  };

  test('comes alone, or with those up to another one', async () => {
    await open();
    await pick(stock);
    await has('Add the stock', 'Raise the price');
    assert.equal(await project.run('log', '-1', '--format=%an, %cn'), 'Luc, Test');

    // The branch already has the first one, and the second one is in conflict.
    const lists = chooseWith(undefined, 'The 3 commits from one to the other, without the merges');
    await pick(currency, stock);
    await eventually(() => assert.equal(lists.length, 1));
    assert.deepEqual(lists[0], [
      'Only the 2 commits that you selected: ',
      'The 3 commits from one to the other, without the merges: ',
    ]);
    await has('Add the stock', 'Raise the price');
    const notices = readNotices();
    await pick(stock, currency);
    await stopsOn('cherryPick', 'Add a discount', 1);
    assert.deepEqual(page.files, { conflicts: 'price.js' });
    await eventually(() =>
      assert.deepEqual(notices, ['1 commit was left out: the branch already has what it changes.']),
    );

    await resolve();
    ask('resume');
    await has('Add the currency', 'Add a discount', 'Add the stock', 'Raise the price');
    await eventually(() => assert.equal(page.draft.text, ''));
  });

  test('can be skipped, or the whole series given up', async () => {
    await open();
    const before = await hashOf('main');
    // Without a common line, there is nothing between them.
    await pick(discount, currency);
    await stopsOn('cherryPick', 'Add a discount', 1);
    const questions = answerWith(undefined, 'Skip', undefined, 'Abort');
    ask('skip');
    await eventually(() => assert.deepEqual(questions, ['Skip this commit?']));
    await stopsOn('cherryPick', 'Add a discount', 1);
    ask('skip');
    await has('Add the currency', 'Raise the price');

    await pick(discount);
    await stopsOn('cherryPick', 'Add a discount', 0);
    ask('abort');
    await eventually(() => assert.equal(questions[2], 'Abort the cherry-pick?'));
    await stopsOn('cherryPick', 'Add a discount', 0);
    assert.deepEqual(page.files, { conflicts: 'price.js' });
    ask('abort');
    await has('Add the currency', 'Raise the price');
    await eventually(() => assert.deepEqual(page.files, {}));
    assert.equal(await hashOf('main~1'), before);
  });

  test('goes on after a commit of the user, and says what stops it', async () => {
    await open();
    const hook = join(project.directory, '.git', 'hooks', 'prepare-commit-msg');
    await project.write('.git/hooks/prepare-commit-msg', '#!/bin/sh\necho "No." >&2\nexit 1\n');
    await chmod(hook, 0o755);
    await pick(stock);
    await fails('cherryPick');
    assert.match(page.problem?.details ?? '', /No\./);
    await stopsOn('cherryPick', 'Add the stock', 0);

    // Nothing else starts until then.
    await pick(currency);
    await fails('cherryPick', 'notFinished');
    await rm(hook);
    ask('resume');
    await has('Add the stock', 'Raise the price');

    await pick(discount, currency);
    await stopsOn('cherryPick', 'Add a discount', 1);
    await resolve();
    const draft = { text: 'My discount', amend: false };
    page.ask({ type: 'commit', repository, draft, all: false, push: false });
    await stopsOn('cherryPick', undefined, 1);
    ask('resume');
    await has('Add the currency', 'My discount', 'Add the stock');
  });

  test('is undone by a new one', async () => {
    await open();
    const raise = await hashOf('main');
    page.ask({ type: 'revert', repository, commit: raise });
    await has('Revert "Raise the price"', 'Raise the price');
    const notices = readNotices();
    // The first commit is the only one with this price again.
    page.ask({ type: 'revert', repository, commit: raise });
    await stopsOrHas();
    assert.deepEqual(notices, [
      'There is nothing to revert: the branch no longer has what this commit changed.',
    ]);
    await eventually(() => assert.equal(page.draft.text, ''));

    async function stopsOrHas() {
      await eventually(() => assert.equal(notices.length, 1));
      await has('Revert "Raise the price"', 'Raise the price');
    }
  });

  test('shows even when VS Code no longer looks at the repository', async () => {
    await open();
    await project.jam();
    const notices = readNotices();
    const raise = await hashOf('main');
    page.ask({ type: 'revert', repository, commit: raise });
    await has('Revert "Raise the price"', 'Raise the price');

    // Git changes nothing this time, and VS Code must look again.
    page.ask({ type: 'revert', repository, commit: raise });
    await eventually(() => assert.equal(notices.length, 1));
    await has('Revert "Raise the price"', 'Raise the price');
    assert.equal(page.problem, undefined);
  });

  test('is refused when it is a merge, or over what the user did not commit', async () => {
    await open('merge');
    await pick('v1.0');
    await fails('cherryPick', 'mergeCommit');
    page.ask({ type: 'revert', repository, commit: await hashOf('v1.0') });
    await fails('revert', 'mergeCommit');
    await change('cart.js', '// Mine\n');
    page.ask({ type: 'revert', repository, commit: await hashOf('main') });
    await fails('revert', 'localChanges');
    assert.equal(page.shown?.operation, undefined);
  });

  test('opens its conflicts in the merge editor of VS Code', async () => {
    await open();
    await pick(discount);
    await stopsOn('cherryPick', 'Add a discount', 0);
    page.ask({ type: 'open', repository, group: 'conflicts', path: 'price.js', pin: true });
    await eventually(() => {
      const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
      assert.ok(tabs.some(({ label }) => label === 'Merging: price.js'));
    });
  });
});

suite('A branch rebased', () => {
  let page: Page;
  let project: Project;
  let repository: string;
  const branch = 'feature/shop';

  setup(async () => {
    project = await openProject('series');
    repository = project.id;
    await project.run('switch', '--quiet', branch);
    await project.run('branch', '--quiet', `--set-upstream-to=origin/${branch}`);
    await project.refresh();
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await eventually(() => {
      assert.ok(page.state.history);
      assert.equal(page.shown?.upstream?.name, `origin/${branch}`);
    });
  });

  teardown(async () => {
    letUserAnswer();
    page.close();
    await project.close();
  });

  /** Answers the questions in place of the user. Returns each one with its details. */
  function agree(...answers: (string | undefined)[]): string[][] {
    const asked: string[][] = [];
    Object.assign(vscode.window, {
      showWarningMessage(question: string, { detail = '' }: vscode.MessageOptions) {
        asked.push([question, ...detail.split('\n\n')]);
        return Promise.resolve(answers.shift());
      },
    });
    return asked;
  }
  const rebase = (onto: string) => page.ask({ type: 'rebase', repository, onto });
  const isIdle = () =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.problem, undefined);
    });
  const stops = () =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.shown?.operation, 'rebase');
      assert.deepEqual(page.shown.progress?.commit?.subject, 'Add a discount');
      assert.equal(page.shown.progress.left, 1);
      assert.deepEqual(page.files, { conflicts: 'price.js' });
    });
  const ends = () =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.problem, undefined);
      assert.equal(page.shown?.operation, undefined);
      assert.equal(page.shown?.branch, branch);
    });
  const resolve = async () => {
    await project.write('price.js', 'export const price = 9;\n');
    await project.refresh();
    page.ask({ type: 'stage', repository, group: 'conflicts', paths: ['price.js'] });
    await eventually(() => assert.deepEqual(page.files, { staged: 'price.js' }));
  };
  const subjects = async () =>
    (await project.run('log', '--format=%s', '--max-count=4')).split('\n');

  test('stops on a conflict and goes to the end, from the tab alone', async () => {
    const before = await project.run('rev-parse', branch);
    const asked = agree(undefined, 'Rebase');
    rebase('refs/remotes/origin/main');
    await eventually(() =>
      assert.deepEqual(asked, [
        [
          'Rebase “feature/shop” onto “origin/main”?',
          '3 commits will be applied again on “origin/main”, with new hashes.',
          '3 commits of the branch are already on “origin/feature/shop”: the next push will have to be forced, and whoever works on this branch will have to take it again.',
        ],
      ]),
    );
    await isIdle();
    assert.equal(await project.run('rev-parse', 'HEAD'), before);

    rebase('refs/remotes/origin/main');
    await stops();
    await resolve();
    page.ask({ type: 'resume', repository });
    await ends();
    assert.deepEqual(await subjects(), [
      'Add the currency',
      'Add a discount',
      'Add the stock',
      'Raise the price',
    ]);
    await eventually(() => {
      assert.equal(page.shown?.upstream?.ahead, 4);
      assert.equal(page.shown.upstream.behind, 3);
    });

    const notices = readNotices();
    rebase('refs/heads/main');
    await eventually(() =>
      assert.deepEqual(notices, [
        '“feature/shop” already has all the commits of “main”: there is nothing to rebase.',
      ]),
    );
  });

  test('opens Claude Code on a conflict, when the user chose it', async () => {
    const claude = pretendClaudeCode('2.1.330');
    try {
      const asked = agree('Rebase with Claude Code', 'Abort', 'Rebase');
      rebase('refs/remotes/origin/main');
      await stops();
      await eventually(() => assert.equal(claude.prompts.length, 1));
      assert.match(asked[0]?.at(-1) ?? '', /^With Claude Code: if the rebase stops/);
      const [prompt = ''] = claude.prompts;
      const commit = page.shown?.progress?.commit?.hash.slice(0, 7);
      const start = `The rebase of "${branch}" onto "main" stopped on conflicts, at the commit ${commit}.`;
      assert.equal(prompt.split('\n')[0], start);
      assert.ok(
        prompt.includes(
          `The repository is in ${JSON.stringify(project.repository.rootUri.fsPath)}.`,
        ),
      );
      assert.ok(prompt.includes('1 file is in conflict:\n- "price.js"\n'));
      // Neither what the files contain, nor what the commits say.
      assert.doesNotMatch(prompt, /export|<<<<|Add a discount/);

      page.ask({ type: 'abort', repository });
      await ends();
      rebase('refs/remotes/origin/main');
      await stops();
      assert.equal(claude.prompts.length, 1);
      page.ask({ type: 'resolveWithClaude', repository });
      await eventually(() => assert.equal(claude.prompts.length, 2));
      assert.equal(claude.prompts[1], prompt);

      // Once there is no conflict left, there is nothing to say.
      await resolve();
      page.ask({ type: 'resolveWithClaude', repository });
      page.ask({ type: 'resume', repository });
      await ends();
      assert.equal(claude.prompts.length, 2);
    } finally {
      claude.dispose();
    }
  });

  test('says when Claude Code is missing or too old', async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes('extension.open'), 'VS Code cannot show an extension.');
    const asked = agree('Rebase');
    const notices = readNotices();
    rebase('refs/remotes/origin/main');
    await stops();
    assert.doesNotMatch(asked[0]?.join('\n') ?? '', /Claude Code/);
    page.ask({ type: 'resolveWithClaude', repository });
    await eventually(() => assert.match(notices[0] ?? '', /^Claude Code is not installed/));

    const claude = pretendClaudeCode('2.1.99');
    try {
      page.ask({ type: 'resolveWithClaude', repository });
      await eventually(() => assert.match(notices[1] ?? '', /^This version of Claude Code cannot/));
      assert.deepEqual(claude.prompts, []);
    } finally {
      claude.dispose();
    }
  });

  test('gives back what the user did not commit', async () => {
    const before = await project.run('rev-parse', branch);
    await project.write('stock.js', '// Mine\n');
    await project.refresh();
    await eventually(() => assert.deepEqual(page.files, { unstaged: 'stock.js' }));
    const asked = agree('Put aside and rebase', 'Abort', 'Put aside and rebase', 'Skip');
    const main = await project.run('rev-parse', 'main');
    rebase(main);
    await stops();
    assert.deepEqual(asked[0], [
      `Rebase “feature/shop” onto “${main.slice(0, 7)}”?`,
      `3 commits will be applied again on “${main.slice(0, 7)}”, with new hashes.`,
      '3 commits of the branch are already on “origin/feature/shop”: the next push will have to be forced, and whoever works on this branch will have to take it again.',
      '1 file has changes that are not committed: Git will put them aside, then bring them back at the end.',
    ]);
    page.ask({ type: 'abort', repository });
    await ends();
    await eventually(() => assert.deepEqual(page.files, { unstaged: 'stock.js' }));
    assert.equal(await project.run('rev-parse', 'HEAD'), before);

    rebase(main);
    await stops();
    page.ask({ type: 'skip', repository });
    await ends();
    await eventually(() => assert.deepEqual(page.files, { unstaged: 'stock.js' }));
    assert.deepEqual((await subjects()).slice(0, 3), [
      'Add the currency',
      'Add the stock',
      'Raise the price',
    ]);
    assert.equal(await project.run('stash', 'list'), '');
  });

  test('keeps in a stash what no longer fits', async () => {
    await project.write('price.js', 'export const price = 5;\n');
    await project.refresh();
    await eventually(() => assert.deepEqual(page.files, { unstaged: 'price.js' }));
    agree('Put aside and rebase');
    const notices = readNotices();
    rebase('refs/heads/main');
    await stops();
    await resolve();
    page.ask({ type: 'resume', repository });
    await ends();
    await eventually(() => {
      assert.equal(notices.length, 1);
      assert.match(notices[0] ?? '', /The stash is still there/);
      assert.deepEqual(page.files, { conflicts: 'price.js' });
      assert.equal(page.state.stashes?.stashes.length, 1);
    });
  });
});

suite('A branch moved to another commit', () => {
  let page: Page;
  let project: Project;
  let repository: string;

  setup(async () => {
    project = await openProject('series');
    repository = project.id;
    page = await Page.open();
    page.ask({ type: 'show', repository });
    await eventually(() => assert.ok(page.state.history));
  });

  teardown(async () => {
    letUserAnswer();
    page.close();
    await project.close();
  });

  const reset = async (revision: string) =>
    page.ask({
      type: 'reset',
      repository,
      commit: await project.run('rev-parse', `${revision}^{commit}`),
    });
  const isAt = (commit: string, files: Page['files']) =>
    eventually(() => {
      assert.equal(page.state.action, undefined);
      assert.equal(page.problem, undefined);
      assert.equal(page.shown?.commit, commit);
      assert.deepEqual(page.files, files);
    });

  test('keeps the files, staged or not', async () => {
    const [last, start] = await Promise.all(
      ['main', 'main~1'].map((name) => project.run('rev-parse', name)),
    );
    const lists = chooseWith(
      undefined,
      'Keep everything, staged (soft)',
      'Keep everything, not staged (mixed)',
    );
    await reset('main~1');
    await eventually(() => assert.equal(lists.length, 1));
    await isAt(last ?? '', {});
    await reset('main~1');
    await isAt(start ?? '', { staged: 'price.js' });
    await reset('main');
    await isAt(start ?? '', { unstaged: 'price.js' });
    assert.equal(page.shown?.branch, 'main');
  });

  test('only loses changes and commits when the user agrees', async () => {
    const start = await project.run('rev-parse', 'main~1');
    await project.run('commit', '--quiet', '--allow-empty', '--message=Mine');
    const last = await project.run('rev-parse', 'main');
    await project.write('price.js', 'export const price = 13;\n');
    await project.write('new.txt', 'New\n');
    await project.run('add', 'new.txt');
    await project.write('notes.txt', 'Mine\n');
    await project.refresh();
    const files = { staged: 'new.txt', unstaged: 'price.js', untracked: 'notes.txt' };
    await isAt(last, files);

    chooseWith(...Array<string>(4).fill('Go back to the files of the commit (hard)'));
    const details: (string | undefined)[] = [];
    const answers = [undefined, 'Reset', 'Reset', 'Reset'];
    Object.assign(vscode.window, {
      showWarningMessage(_question: string, { detail }: vscode.MessageOptions) {
        details.push(detail);
        return Promise.resolve(answers.shift());
      },
    });
    await reset('main~2');
    await eventually(() => assert.equal(details.length, 1));
    // The remote has the other commit.
    assert.match(details[0] ?? '', /^2 files have changes .+\n\n1 commit will no longer be/);
    await isAt(last, files);
    await reset('main~2');
    await isAt(start, { untracked: 'notes.txt' });

    await reset('main');
    await eventually(() => assert.equal(details.length, 3));
    assert.match(details[2] ?? '', /^You will lose nothing/);

    // Git would write over this file, which it does not follow.
    await project.write('stock.js', '// Mine\n');
    await reset('origin/feature/shop');
    await eventually(() => assert.equal(details.length, 4));
    assert.match(details[3] ?? '', /^1 file has changes that are not committed[^\n]+$/);
  });
});
