import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'vitest';
import { createRepository, git, type FixtureName } from '../fixtures/repositories.ts';

/** Makes the repository in a temporary directory and returns a function that runs Git in it. */
async function make(name: FixtureName, { onTestFinished }: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), `blaisediff-${name}-`));
  onTestFinished(() => rm(directory, { recursive: true, force: true, maxRetries: 5 }));
  await createRepository(name, directory);
  return async (...args: string[]) => (await git(directory, args)).trim();
}

describe.concurrent('test repositories', () => {
  it.for([
    ['merge', '51484941f952d4e37e587852712e5edd61144299'],
    ['large', '9304e684711ff11a45b7f77441498d6e74f5c1fe'],
  ] as const)('%s: the same commits on every machine', async ([name, hash], context) => {
    const run = await make(name, context);
    context.expect(await run('rev-parse', 'main')).toBe(hash);
  });

  it('linear: one commit after the other', async (context) => {
    const run = await make('linear', context);
    context.expect(await run('rev-list', '--count', '--all')).toBe('5');
    context.expect(await run('rev-list', '--count', '--merges', '--all')).toBe('0');
    context.expect(await run('status', '--porcelain')).toBe('');
    context
      .expect(await run('ls-tree', '-r', '-z', '--name-only', 'main~2'))
      .toContain('docs/résumé de la réunion.md');
  });

  it('merge: a merged branch, a branch to merge and a tag', async (context) => {
    const run = await make('merge', context);
    context
      .expect((await run('branch', '--format=%(refname:short)')).split('\n'))
      .toEqual(['feature/export', 'feature/search', 'main']);
    context.expect(await run('log', '-1', '--format=%s', 'v1.0')).toContain('Merge branch');
    context.expect(await run('rev-list', '--count', 'main..feature/search')).toBe('1');
    context.expect(await run('status', '--porcelain')).toBe('');
  });

  it('rename: a move, then a new name with a change', async (context) => {
    const run = await make('rename', context);
    const changes = await run('-c', 'core.quotePath=false', 'log', '--format=', '--name-status');
    context
      .expect(changes.split('\n').slice(0, 2))
      .toEqual([
        context.expect.stringMatching(/^R0\d\d\tdocs\/notes\.txt\tdocs\/été 2026\.txt$/),
        'R100\tnotes.txt\tdocs/notes.txt',
      ]);
  });

  it('binary: a file that Git cannot compare line by line', async (context) => {
    const run = await make('binary', context);
    context.expect(await run('diff', '--numstat', 'main~1', 'main')).toBe('-\t-\tlogo.png');
  });

  it('empty: no commit yet', async (context) => {
    const run = await make('empty', context);
    context.expect(await run('rev-list', '--count', '--all')).toBe('0');
    context.expect(await run('symbolic-ref', 'HEAD')).toBe('refs/heads/main');
  });

  it('detached: HEAD is on a commit, not on a branch', async (context) => {
    const run = await make('detached', context);
    await context.expect(run('symbolic-ref', '--quiet', 'HEAD')).rejects.toThrow();
    context.expect(await run('log', '-1', '--format=%s')).toBe('Add the meeting notes');
    context.expect(await run('status', '--porcelain')).toBe('');
  });

  it('large: 10,000 commits and 1,000 merges', async (context) => {
    const run = await make('large', context);
    context.expect(await run('rev-list', '--count', '--all')).toBe('10000');
    context.expect(await run('rev-list', '--count', '--merges', '--all')).toBe('1000');
  });
});
