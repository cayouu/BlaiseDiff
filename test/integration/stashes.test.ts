import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import type { Difference } from '../../src/core/comparison.ts';
import { compareStash, readStashes } from '../../src/git/commits.ts';
import { History } from '../../src/git/history.ts';
import { makeRepository } from './temporary.ts';

const main = '51484941f952d4e37e587852712e5edd61144299';
const withoutSearch = { author: undefined, path: undefined, lines: undefined };

const describeAll = (differences: readonly Difference[]) =>
  differences.map(({ file: { status, path } }) => `${status} ${path}`);

describe.concurrent('the stashes', () => {
  it('are read with where the user was', async (context) => {
    const { git, run } = await makeRepository('stash', context);
    // With this setting, Git would write the signatures among the stashes.
    await run('config', 'log.showSignature', 'true');
    const search = await run('rev-parse', 'feature/search');
    context.expect(await readStashes(git)).toEqual([
      {
        index: 0,
        hash: await run('rev-parse', 'stash@{0}'),
        base: main,
        untracked: await run('rev-parse', 'stash@{0}^3'),
        message: 'Show the total: first try',
        branch: 'main',
        author: 'Test',
        date: 1767632400,
      },
      {
        index: 1,
        hash: await run('rev-parse', 'stash@{1}'),
        base: search,
        untracked: undefined,
        message: `WIP on feature/search: ${search.slice(0, 7)} Add the search`,
        branch: 'feature/search',
        author: 'Test',
        date: 1767628800,
      },
    ]);
  });

  it.for(['merge', 'empty'] as const)('are none in: %s', async (name, context) => {
    const { git } = await makeRepository(name, context);
    context.expect(await readStashes(git)).toEqual([]);
  });

  it('have the files that the user changed, and the untracked ones', async (context) => {
    const { git } = await makeRepository('stash', context);
    const [last, first] = await readStashes(git);
    if (!last || !first) throw new Error('The repository has two stashes.');
    const differences = await compareStash(git, last);
    context.expect(describeAll(differences)).toEqual(['modified cart.js', 'untracked docs/été.md']);
    const [changed, added] = differences;
    context.expect(changed?.file.lines).toEqual({ added: 1, removed: 1 });
    context.expect(added?.file.lines).toBeUndefined();
    // Git has the content of both: the user can open them.
    context.expect(added?.before).toBeUndefined();
    context.expect(added?.after?.hash).toMatch(/^[0-9a-f]{40}$/);
    context.expect(describeAll(await compareStash(git, first))).toEqual(['modified search.js']);
  });
});

describe.concurrent('the history with stashes', () => {
  /** The subjects of the rows, with the labels of the stashes. */
  const read = async (history: History) => {
    const page = await history.refresh(main);
    return page?.commits.map(({ subject, labels }) => {
      const stash = labels.find(({ kind }) => kind === 'stash');
      return stash ? `${stash.name} ${subject}` : subject;
    });
  };

  it('has each stash just before the commit that it was made on', async (context) => {
    const { git } = await makeRepository('stash', context);
    const history = new History(git);
    const page = await history.refresh(main);
    const rows = page?.commits.map(({ subject }) => subject);
    context
      .expect(rows)
      .toEqual([
        'Show the total: first try',
        'Fix the total',
        context.expect.stringMatching(/^WIP on feature\/search: /),
        'Add the search',
        "Merge branch 'feature/export'",
        'Compute the total',
        'Add the export',
        'Add the cart',
        'Start the project',
      ]);
    // A single line in the graph: Git keeps what was staged and the untracked files apart.
    context.expect(page?.commits[0]).toEqual({
      hash: history.stashes[0]?.hash,
      parents: [main],
      subject: 'Show the total: first try',
      author: 'Test',
      date: 1767632400,
      labels: [{ kind: 'stash', name: 'stash@{0}' }],
    });
    // The page counts the rows that it has to ask for those that follow.
    context.expect(page?.isComplete).toBe(true);
    context.expect(await history.readMore(9)).toMatchObject({ from: 9, commits: [] });
  });

  it('starts over when a stash comes or goes', async (context) => {
    const { directory, git, run } = await makeRepository('stash', context);
    const history = new History(git);
    await history.refresh(main);
    context.expect(await history.refresh(main)).toBeUndefined();

    // Neither a branch nor the last stash moves.
    await run('stash', 'drop', '--quiet', 'stash@{1}');
    context.expect((await history.refresh(main))?.commits).toHaveLength(8);
    context.expect(history.stashes).toHaveLength(1);

    await writeFile(join(directory, 'README.md'), '# Another shop\n');
    await run('stash', 'push', '--quiet');
    const rows = await read(history);
    context.expect(rows?.slice(0, 3)).toEqual([
      // The last one comes first.
      `stash@{0} WIP on main: ${main.slice(0, 7)} Fix the total`,
      'stash@{1} Show the total: first try',
      'Fix the total',
    ]);

    await run('stash', 'clear');
    context.expect((await history.refresh(main))?.commits).toHaveLength(7);
    context.expect(history.stashes).toEqual([]);
  });

  it('only has those of the commits that it shows', async (context) => {
    const { git } = await makeRepository('stash', context);
    const history = new History(git);
    await history.refresh(main);
    history.show('refs/heads/feature/search');
    context.expect((await read(history))?.filter((row) => row.startsWith('stash'))).toHaveLength(1);

    // What the user looks for is a commit.
    history.show(undefined);
    history.search({ text: 'total', ...withoutSearch });
    context.expect(await read(history)).toEqual(['Fix the total', 'Compute the total']);
    // The others are still there for the page to list them.
    context.expect(history.stashes).toHaveLength(2);
  });

  it('has a stash only once when a branch is on it', async (context) => {
    const { git, run } = await makeRepository('stash', context);
    await run('branch', 'kept', 'stash@{0}');
    const page = await new History(git).refresh(main);
    const rows = page?.commits.filter(({ labels }) => labels.some(({ kind }) => kind === 'stash'));
    context.expect(rows?.map(({ labels }) => labels)).toEqual([
      [
        { kind: 'branch', name: 'kept' },
        { kind: 'stash', name: 'stash@{0}' },
      ],
      [{ kind: 'stash', name: 'stash@{1}' }],
    ]);
  });
});
