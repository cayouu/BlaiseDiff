import { chmod, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'vitest';
import type { Version } from '../../src/core/comparison.ts';
import { createWriter } from '../../src/git/run.ts';
import { bringBack, findObstacle, hasOwnChanges, isAlready } from '../../src/git/versions.ts';
import { makeRepository } from './temporary.ts';

const PATH = 'src/[a] b.txt';

/** A file that has two versions in Git, and the tools to look at the one on the disk. */
async function makeFile(context: TestContext) {
  const repository = await makeRepository('empty', context);
  const { directory, run, git } = repository;
  await mkdir(join(directory, 'src'));
  const write = (content: string, path = PATH) => writeFile(join(directory, path), content);
  const commit = async (content: string) => {
    await write(content);
    await run('add', '--all');
    await run('commit', '--quiet', '--message=Change');
    return run('rev-parse', 'HEAD');
  };
  const first = await commit('one\n');
  await commit('two\n');
  return {
    ...repository,
    first,
    write,
    writer: createWriter('git', directory),
    remove: () => rm(join(directory, PATH)),
    read: () => readFile(join(directory, PATH), 'utf8'),
    status: () => run('status', '--porcelain', '-z'),
    hasChanges: (path = PATH, ignoresCase = false) =>
      hasOwnChanges(git, directory, path, ignoresCase),
  };
}

describe.concurrent('hasOwnChanges', () => {
  it('finds what Git has nowhere', async (context) => {
    const { directory, run, write, remove, hasChanges } = await makeFile(context);
    const { expect } = context;
    expect(await hasChanges()).toBe(false);
    await write('three\n');
    expect(await hasChanges()).toBe(true);
    // Git has what is staged: it stays there.
    await run('add', '--all');
    expect(await hasChanges()).toBe(false);
    await write('four\n');
    expect(await hasChanges()).toBe(true);

    // Nothing to lose without a file, but one that Git no longer tracks is not anywhere else.
    await remove();
    expect(await hasChanges()).toBe(false);
    await run('rm', '--quiet', '--cached', '--force', '--', PATH);
    expect(await hasChanges()).toBe(false);
    await write('five\n');
    expect(await hasChanges()).toBe(true);

    // Even when the status does not show it.
    await writeFile(join(directory, '.gitignore'), '*.log\n');
    await write('kept\n', 'src/mine.log');
    expect(await hasChanges('src/mine.log')).toBe(true);
    expect(await hasChanges('src/other.log')).toBe(false);
  });

  it('takes the name of the file as it is', async (context) => {
    const { write, hasChanges } = await makeFile(context);
    // The pattern `[a] b.txt` has the name `a b.txt`.
    await write('other\n', 'src/a b.txt');
    context.expect(await hasChanges()).toBe(false);
    context.expect(await hasChanges('src/a b.txt')).toBe(true);
  });

  it('finds the file that another case names', async (context) => {
    const { run, write, hasChanges } = await makeFile(context);
    if ((await run('config', 'core.ignorecase').catch(() => 'false')) !== 'true') context.skip();
    await write('three\n');
    context.expect(await hasChanges(PATH.toUpperCase(), true)).toBe(true);
  });

  it('does not lose the file of a conflict', async (context) => {
    const { run, write, remove, commitDeletion, hasChanges } = await makeConflict(context);
    await write('ours\n');
    await run('commit', '--quiet', '--all', '--message=Ours');
    // The other branch deleted the file, that the user is resolving.
    await run('merge', commitDeletion).catch(() => undefined);
    context.expect(await run('status', '--porcelain')).toMatch(/^UD /);
    context.expect(await hasChanges()).toBe(true);
    await remove();
    context.expect(await hasChanges()).toBe(false);
  });
});

async function makeConflict(context: TestContext) {
  const file = await makeFile(context);
  const { run } = file;
  await run('checkout', '--quiet', '-b', 'other');
  await run('rm', '--quiet', '--', PATH);
  await run('commit', '--quiet', '--message=Delete');
  const commitDeletion = await run('rev-parse', 'HEAD');
  await run('checkout', '--quiet', 'main');
  return { ...file, commitDeletion };
}

describe.concurrent('isAlready', () => {
  it('tells whether the file is the same as in a commit', async (context) => {
    const { directory, git, run, first, write, remove } = await makeFile(context);
    const { expect } = context;
    const version: Version = {
      path: PATH,
      hash: await run('rev-parse', `${first}:${PATH}`),
      isSubmodule: false,
      mode: '100644',
    };
    const isSame = (other: Partial<Version> = {}) =>
      isAlready(git, directory, { ...version, ...other });
    expect(await isSame()).toBe(false);
    await write('one\n');
    expect(await isSame()).toBe(true);
    // Whatever the end of its lines, when Git would write them so.
    await run('config', 'core.autocrlf', 'true');
    await write('one\r\n');
    expect(await isSame()).toBe(true);
    await run('config', 'core.autocrlf', 'false');
    expect(await isSame()).toBe(false);

    await write('one\n');
    if (process.platform !== 'win32') {
      expect(await isSame({ mode: '100755' })).toBe(false);
      await chmod(join(directory, PATH), 0o755);
      expect(await isSame({ mode: '100755' })).toBe(true);
      expect(await isSame()).toBe(false);
    }
    await remove();
    expect(await isSame()).toBe(false);
    await mkdir(join(directory, PATH));
    expect(await isSame()).toBe(false);
  });
});

describe.concurrent('findObstacle', () => {
  it('finds what Git would delete to write the file', async (context) => {
    const { directory, write } = await makeFile(context);
    const find = (path: string) => findObstacle(directory, path);
    context.expect(await find(PATH)).toBeUndefined();
    context.expect(await find('src/new/file.txt')).toBeUndefined();
    // A folder that has the name of the file.
    context.expect(await find('src')).toBe('src');
    // A file that has the name of a folder.
    context.expect(await find(`${PATH}/file.txt`)).toBe(PATH);
    await mkdir(join(directory, 'folder/inside'), { recursive: true });
    await write('kept\n', 'folder/inside/file.txt');
    context.expect(await find('folder/inside')).toBe('folder/inside');
  });

  it('does not follow a link out of the repository', async (context) => {
    const { directory } = await makeFile(context);
    // On Windows, a link to a folder that needs no rights.
    await symlink(join(directory, 'src'), join(directory, 'link'), 'junction');
    context.expect(await findObstacle(directory, 'link/file.txt')).toBe('link');
  });
});

describe.concurrent('bringBack', () => {
  it('writes the file, and leaves what is staged', async (context) => {
    const { run, first, write, writer, read, status } = await makeFile(context);
    await bringBack(writer, first, PATH);
    context.expect(await read()).toBe('one\n');
    context.expect(await status()).toBe(`M ${PATH}\0`);

    await write('three\n');
    await run('add', '--all');
    await bringBack(writer, first, PATH);
    context.expect(await read()).toBe('one\n');
    context.expect(await run('show', `:${PATH}`)).toBe('three');
  });

  it('writes a file that no longer exists, in a folder that is gone', async (context) => {
    const { directory, run, first, writer, read, status } = await makeFile(context);
    await run('rm', '--quiet', '-r', 'src');
    await run('commit', '--quiet', '--message=Delete');
    await rm(join(directory, 'src'), { recursive: true, force: true });
    await bringBack(writer, first, PATH);
    context.expect(await read()).toBe('one\n');
    context.expect(await status()).toBe('?? src/\0');
  });
});
