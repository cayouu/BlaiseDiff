import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, it, type TestContext } from 'vitest';
import { listBranches } from '../../src/core/branches.ts';
import { parseRefs, REF_FORMAT } from '../../src/core/history.ts';
import { countLost } from '../../src/git/commits.ts';
import { findMerged } from '../../src/git/merged.ts';
import { makeDirectory, makeRepository } from './temporary.ts';

/** A repository where a test makes branches, then merges them as it wants. */
async function makeBranches(context: TestContext) {
  const repository = await makeRepository('linear', context);
  const { directory, run, git } = repository;
  const commit = async (files: Record<string, string | Buffer>, subject = 'Work') => {
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(directory, path)), { recursive: true });
      await writeFile(join(directory, path), content);
    }
    await run('add', '--all');
    await run('commit', '--quiet', `--message=${subject}`);
  };
  return {
    ...repository,
    commit,
    /** Makes a branch from `main`, with a commit for each of these sets of files. */
    branch: async (name: string, ...commits: Record<string, string | Buffer>[]) => {
      await run('checkout', '--quiet', '-b', name, 'main');
      for (const files of commits) await commit(files, `Work on ${name}`);
      await run('checkout', '--quiet', 'main');
    },
    squash: async (name: string) => {
      await run('merge', '--quiet', '--squash', name);
      await run('commit', '--quiet', `--message=Squash ${name}`);
    },
    /** What the user can delete, as `name: way`. */
    find: async (base = 'refs/heads/main') => {
      const refs = await git(['for-each-ref', `--format=${REF_FORMAT}`]);
      const found = await findMerged(git, base, listBranches(parseRefs(String(refs))));
      return found.map(({ name, way }) => `${name}: ${way}`).sort();
    },
  };
}

describe.concurrent('findMerged', () => {
  it('finds the branches whose commits are all in the base', async (context) => {
    const { run, branch, find } = await makeBranches(context);
    await branch('done', { 'done.txt': '1\n' });
    await branch('open', { 'open.txt': '1\n' });
    await run('merge', '--quiet', '--no-ff', '--no-edit', 'done');
    context.expect(await find()).toEqual(['done: merged']);
  });

  it('finds a branch whose commits all have a copy', async (context) => {
    const { run, commit, branch, find } = await makeBranches(context);
    await branch('rebased', { 'a.txt': '1\n' }, { 'a.txt': '1\n2\n', 'b.txt': '1\n' });
    await branch('half', { 'd.txt': '1\n' }, { 'e.txt': '1\n' });
    await commit({ 'other.txt': '1\n' });
    await run('cherry-pick', 'rebased~1', 'rebased', 'half~1');
    context.expect(await find()).toEqual(['rebased: rebased']);
  });

  it('finds a branch that a single commit has', async (context) => {
    const { commit, branch, squash, find } = await makeBranches(context);
    await branch('squashed', { 'c.txt': '1\n' }, { 'c.txt': '1\n2\n', 'src/add.js': 'new\n' });
    await commit({ 'other.txt': '1\n' });
    await squash('squashed');
    // Whatever others did since then.
    await commit({ 'c.txt': 'changed\n' });
    context.expect(await find()).toEqual(['squashed: squashed']);
  });

  it('keeps a branch that has more than what was squashed', async (context) => {
    const { run, commit, branch, squash, find } = await makeBranches(context);
    await branch('more', { 'a.txt': '1\n' });
    await squash('more');
    context.expect(await find()).toHaveLength(1);
    await run('checkout', '--quiet', 'more');
    await commit({ 'a.txt': '1\n2\n' });
    await run('checkout', '--quiet', 'main');
    context.expect(await find()).toEqual([]);
  });

  it('keeps a branch whose binary file is another one in the base', async (context) => {
    const { commit, branch, find } = await makeBranches(context);
    const image = (last: number) => Buffer.from([0, 1, 2, 0, last]);
    await branch('mine', { 'logo.png': image(1) }, { 'text.txt': '1\n' });
    await branch('same', { 'logo.png': image(2) }, { 'text.txt': '1\n' });
    await commit({ 'logo.png': image(2), 'text.txt': '1\n' });
    context.expect(await find()).toEqual(['same: squashed']);
  });

  it('keeps a branch that resolved a conflict in its own way', async (context) => {
    const { run, commit, branch, find } = await makeBranches(context);
    await branch('resolved', { 'a.txt': 'mine\n' });
    await commit({ 'a.txt': 'theirs\n' });
    await run('checkout', '--quiet', 'resolved');
    await run('merge', '--quiet', 'main').catch(() => undefined);
    await commit({ 'a.txt': 'both\n' });
    await run('checkout', '--quiet', 'main');
    context.expect(await find()).toEqual([]);
  });

  it('never proposes the base, nor what is checked out', async (context) => {
    const { run, branch, find } = await makeBranches(context);
    await branch('elsewhere');
    await branch('current');
    await branch('develop');
    await run('worktree', 'add', '--quiet', await makeDirectory(context), 'elsewhere');
    await run('checkout', '--quiet', 'current');
    context.expect(await find()).toEqual(['develop: merged']);
    // Neither the one that the user pushes to the base.
    await run('update-ref', 'refs/remotes/origin/main', 'main');
    context.expect(await find('refs/remotes/origin/main')).toEqual(['develop: merged']);
  });

  it('looks at both sides of the base', async (context) => {
    const { run, branch, find } = await makeBranches(context);
    await run('update-ref', 'refs/remotes/origin/main', 'main');
    await branch('done', { 'done.txt': '1\n' });
    // Not pushed yet: only the local branch has it.
    await run('merge', '--quiet', '--no-ff', '--no-edit', 'done');
    context.expect(await find('refs/remotes/origin/main')).toEqual(['done: merged']);
  });
});

it('counts what several branches have together, and nothing else', async (context) => {
  const { git, run, branch } = await makeBranches(context);
  await branch('one', { 'a.txt': '1\n' });
  await run('branch', '--quiet', 'two', 'one');
  const lost = (...names: string[]) =>
    countLost(
      git,
      names.map((name) => `refs/heads/${name}`),
    );
  // Each of them has the commit of the other one.
  context.expect(await lost('one')).toBe(0);
  context.expect(await lost('two')).toBe(0);
  context.expect(await lost('one', 'two')).toBe(1);
});
