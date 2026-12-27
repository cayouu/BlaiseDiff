import { readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'vitest';
import { createWriter } from '../../src/git/run.ts';
import { stashAll, stashPaths } from '../../src/git/stash.ts';
import { makeRepository } from './temporary.ts';

async function makeFiles(context: TestContext) {
  const repository = await makeRepository('linear', context);
  const { directory, run } = repository;
  const write = (path: string, content: string) => writeFile(join(directory, path), content);
  const start = async (files: Record<string, string>) => {
    for (const [path, content] of Object.entries(files)) await write(path, content);
    await run('add', '--all');
  };
  await start({ 'one.txt': '1\n', 'two.txt': '2\n', 'old.txt': 'old\n', '[a].txt': 'a\n' });
  await run('commit', '--quiet', '--message=Start');
  return {
    ...repository,
    git: createWriter('git', directory),
    write,
    start,
    read: (path: string) => readFile(join(directory, path), 'utf8'),
    status: async () => (await run('status', '--porcelain')).split('\n').map((line) => line.trim()),
    /** What the last stash has: in the files, then in the index. */
    stashed: async () => {
      const show = await run('stash', 'show', '--name-only', '--no-renames', '--include-untracked');
      return [show, await run('diff', '--name-only', 'HEAD', 'stash@{0}^2')].map((names) =>
        names.split('\n').filter(Boolean),
      );
    },
  };
}

describe.concurrent('a stash of everything', () => {
  it('leaves the untracked files, unless the user wants them', async (context) => {
    const { git, run, write, start, status, stashed } = await makeFiles(context);
    await start({ 'one.txt': '10\n' });
    await write('two.txt', '20\n');
    await write('new.txt', 'new\n');

    // The message cannot be taken for an option.
    context.expect(await stashAll(git, false, '--all of it')).toBe(true);
    context.expect(await status()).toEqual(['?? new.txt']);
    context.expect(await stashed()).toEqual([['one.txt', 'two.txt'], ['one.txt']]);
    context.expect(await run('stash', 'list')).toBe('stash@{0}: On main: --all of it');

    context.expect(await stashAll(git, false, '')).toBe(false);
    context.expect(await stashAll(git, true, '')).toBe(true);
    context.expect(await status()).toEqual(['']);
    context.expect((await stashed())[0]).toEqual(['new.txt']);
    context.expect(await run('stash', 'list')).toMatch(/^stash@\{0\}: WIP on main: .+\n.+$/);
  });
});

describe.concurrent('a stash of some files', () => {
  it('leaves what is staged in the others', async (context) => {
    const { directory, git, run, write, start, read, status, stashed } = await makeFiles(context);
    await run('mv', 'old.txt', 'new.txt');
    await start({ 'one.txt': '10\n', 'two.txt': '20\n', 'added.txt': 'added\n' });
    await write('one.txt', '11\n');
    await write('two.txt', '22\n');
    await write('[a].txt', 'aa\n');
    // Git would take the name of the third one for a pattern that has the first one.
    await write('a.txt', 'not this one\n');
    await write('é 1.txt', 'this one\n');

    const files = { paths: ['two.txt', '[a].txt', 'é 1.txt'], hasUntracked: true };
    context.expect(await stashPaths(git, directory, files, 'Some files')).toBe(true);
    context
      .expect(await status())
      .toEqual(['A  added.txt', 'R  old.txt -> new.txt', 'MM one.txt', '?? a.txt']);
    context.expect(await run('show', ':one.txt')).toBe('10');
    context.expect(await read('two.txt')).toBe('2\n');
    const names = ['[a].txt', 'two.txt', '"\\303\\251 1.txt"'];
    context.expect(await stashed()).toEqual([names, ['two.txt']]);
    context.expect(await run('log', '-1', '--format=%gs', '-g', 'stash')).toContain('Some files');
    context.expect((await readdir(join(directory, '.git'))).join(' ')).not.toContain('blaisediff');

    // The others still have what they had: it does not stop these from coming back.
    await run('stash', 'pop', '--quiet');
    context.expect(await read('two.txt')).toBe('22\n');
    context.expect(await read('é 1.txt')).toBe('this one\n');
    context.expect(await run('show', ':one.txt')).toBe('10');
  });

  it('sees a change as old as the index, which leaves the size of the file', async (context) => {
    const { directory, git, run, write, read, status } = await makeFiles(context);
    // Git only looks inside such a file because the index is not newer than the file.
    await run('config', 'core.trustctime', 'false');
    const date = new Date('2026-01-01T12:00:00Z');
    const setDate = (path: string) => utimes(join(directory, path), date, date);
    await write('two.txt', '20\n');
    await setDate('two.txt');
    await run('add', 'two.txt');
    await write('two.txt', '22\n');
    await setDate('two.txt');
    await setDate('.git/index');

    const files = { paths: ['two.txt'], hasUntracked: false };
    context.expect(await stashPaths(git, directory, files, '')).toBe(true);
    context.expect(await status()).toEqual(['']);
    await run('stash', 'pop', '--quiet');
    context.expect(await read('two.txt')).toBe('22\n');
  });

  it('takes the files that are renamed or deleted, staged or not', async (context) => {
    const { directory, git, run, status, stashed } = await makeFiles(context);
    await run('mv', 'old.txt', 'new.txt');
    await run('rm', '--quiet', 'one.txt');
    await rm(join(directory, 'two.txt'));
    const files = { paths: ['new.txt', 'old.txt', 'one.txt', 'two.txt'], hasUntracked: false };
    context.expect(await stashPaths(git, directory, files, '')).toBe(true);
    context.expect(await status()).toEqual(['']);
    context.expect((await stashed())[0]).toEqual(files.paths);
    context.expect(await run('stash', 'list')).toMatch(/WIP on main/);

    await run('stash', 'pop', '--quiet');
    const names = (await readdir(directory)).filter((name) => /^(new|old|one|two)/.test(name));
    context.expect(names).toEqual(['new.txt']);
  });

  it('changes nothing when there is nothing to put aside, or when Git fails', async (context) => {
    const { directory, git, run, start, status } = await makeFiles(context);
    await start({ 'one.txt': '10\n' });
    const files = { paths: ['two.txt'], hasUntracked: false };
    context.expect(await stashPaths(git, directory, files, '')).toBe(false);
    const missing = { ...files, paths: ['unknown.txt'] };
    await context.expect(stashPaths(git, directory, missing, '')).rejects.toThrow(/pathspec/);
    context.expect(await status()).toEqual(['M  one.txt']);
    context.expect(await run('stash', 'list')).toBe('');
    context.expect((await readdir(join(directory, '.git'))).join(' ')).not.toContain('blaisediff');
  });
});
