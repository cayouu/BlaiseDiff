import { describe, it } from 'vitest';
import { makeRepository } from './temporary.ts';

describe.concurrent('test repositories', () => {
  it.for([
    ['merge', '51484941f952d4e37e587852712e5edd61144299'],
    ['large', '9304e684711ff11a45b7f77441498d6e74f5c1fe'],
  ] as const)('%s: the same commits on every machine', async ([name, hash], context) => {
    const { run } = await makeRepository(name, context);
    context.expect(await run('rev-parse', 'main')).toBe(hash);
  });

  it('linear: one commit after the other', async (context) => {
    const { run } = await makeRepository('linear', context);
    context.expect(await run('rev-list', '--count', '--all')).toBe('5');
    context.expect(await run('rev-list', '--count', '--merges', '--all')).toBe('0');
    context.expect(await run('status', '--porcelain')).toBe('');
    context
      .expect(await run('ls-tree', '-r', '-z', '--name-only', 'main~2'))
      .toContain('docs/résumé de la réunion.md');
  });

  it('merge: a merged branch, a branch to merge and a tag', async (context) => {
    const { run } = await makeRepository('merge', context);
    context
      .expect((await run('branch', '--format=%(refname:short)')).split('\n'))
      .toEqual(['feature/export', 'feature/search', 'main']);
    context.expect(await run('log', '-1', '--format=%s', 'v1.0')).toContain('Merge branch');
    context.expect(await run('rev-list', '--count', 'main..feature/search')).toBe('1');
    context.expect(await run('status', '--porcelain')).toBe('');
  });

  it('rename: a move, then a new name with a change', async (context) => {
    const { run } = await makeRepository('rename', context);
    const changes = await run('-c', 'core.quotePath=false', 'log', '--format=', '--name-status');
    context
      .expect(changes.split('\n').slice(0, 2))
      .toEqual([
        context.expect.stringMatching(/^R0\d\d\tdocs\/notes\.txt\tdocs\/été 2026\.txt$/),
        'R100\tnotes.txt\tdocs/notes.txt',
      ]);
  });

  it('binary: a file that Git cannot compare line by line', async (context) => {
    const { run } = await makeRepository('binary', context);
    context.expect(await run('diff', '--numstat', 'main~1', 'main')).toBe('-\t-\tlogo.png');
  });

  it('empty: no commit yet', async (context) => {
    const { run } = await makeRepository('empty', context);
    context.expect(await run('rev-list', '--count', '--all')).toBe('0');
    context.expect(await run('symbolic-ref', 'HEAD')).toBe('refs/heads/main');
  });

  it('detached: HEAD is on a commit, not on a branch', async (context) => {
    const { run } = await makeRepository('detached', context);
    await context.expect(run('symbolic-ref', '--quiet', 'HEAD')).rejects.toThrow();
    context.expect(await run('log', '-1', '--format=%s')).toBe('Add the meeting notes');
    context.expect(await run('status', '--porcelain')).toBe('');
  });

  it('stash: the same stashes on every machine', async (context) => {
    const { run } = await makeRepository('stash', context);
    context
      .expect((await run('rev-parse', 'stash@{0}', 'stash@{1}')).split('\n'))
      .toEqual([
        '70c1e09184721680083c249ff432bd6c622a1257',
        '4fdcb8be8cc1566e8c3cff5c08aff8921bc12503',
      ]);
    context.expect(await run('symbolic-ref', '--short', 'HEAD')).toBe('main');
    context.expect(await run('status', '--porcelain')).toBe('');
  });

  it('large: 10,000 commits and 1,000 merges', async (context) => {
    const { run } = await makeRepository('large', context);
    context.expect(await run('rev-list', '--count', '--all')).toBe('10000');
    context.expect(await run('rev-list', '--count', '--merges', '--all')).toBe('1000');
  });
});
