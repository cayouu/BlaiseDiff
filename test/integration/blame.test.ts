import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import type { BlamedLines } from '../../src/core/blame.ts';
import { findLines, readBlame, readChanges } from '../../src/git/blame.ts';
import { makeRepository } from './temporary.ts';

const path = 'docs/été 2026.txt';
/** The twenty lines of the file, as the last commit has them. */
const text = Array.from({ length: 20 }, (_, line) =>
  line === 9 ? 'Line ten\n' : `Line ${line + 1}\n`,
).join('');

/** The subject of the commit of each group of lines, in the order of the file. */
const read = (groups: readonly BlamedLines[]) =>
  groups
    .toSorted((one, other) => one.start - other.start)
    .map(({ commit, start, count }) => [commit?.subject, start, count]);

describe.concurrent('the blame', () => {
  it('finds the commit that last changed each line, under the old names of the file', async (context) => {
    const { directory, git, run } = await makeRepository('rename', context);
    const head = await run('rev-parse', 'main');
    // Whatever the file has become since the commit.
    await writeFile(join(directory, path), 'Something else\n');
    const groups = await readBlame(git, path, head);
    context.expect(read(groups)).toEqual([
      ['Start the project', 1, 9],
      ['Rename and change the notes', 10, 1],
      ['Start the project', 11, 10],
    ]);
    const [changed] = groups.filter(({ start }) => start === 10);
    context.expect(changed?.commit).toMatchObject({ author: 'Ana', date: 1767610800, hash: head });
    context.expect(changed?.origin).toEqual({ start: 10, path });
    const [first] = groups.filter(({ start }) => start === 1);
    context.expect(first?.origin).toEqual({ start: 1, path: 'notes.txt' });

    // An older commit has the file under another name, and its tenth line is as old as the others.
    const previous = await run('rev-parse', 'main~1');
    context
      .expect(read(await readBlame(git, 'docs/notes.txt', previous)))
      .toEqual([['Start the project', 1, 20]]);
    await context.expect(readBlame(git, path, previous)).rejects.toThrow(/no such path/);
  });

  it('tells the lines that the commit has from the new ones, on the disk or in an editor', async (context) => {
    const { directory, git, run } = await makeRepository('rename', context);
    const head = await run('rev-parse', 'main');
    /** The first line of each group in the file and in the commit, which has it or not. */
    const compare = async (contents?: string, file = path, commit = head) =>
      (await readChanges(git, file, commit, contents))
        .toSorted((one, other) => one.start - other.start)
        .map(({ commit: blamed, start, count, origin }) =>
          blamed ? [start, count, origin.start, origin.path] : [start, count],
        );

    context.expect(await compare()).toEqual([[1, 20, 1, path]]);
    const [whole] = await readChanges(git, path, head, undefined);
    context.expect(whole?.commit?.hash).toBe(head);

    await writeFile(join(directory, path), `New first\n${text}`);
    context.expect(await compare()).toEqual([
      [1, 1],
      [2, 20, 1, path],
    ]);

    // What the editor has, and did not save: Git does not read the disk.
    const contents = text.replace('Line 5\n', 'Line five\n').replace('Line 20\n', '');
    context.expect(await compare(contents)).toEqual([
      [1, 4, 1, path],
      [5, 1],
      [6, 14, 6, path],
    ]);
    context.expect(await compare('')).toEqual([]);

    // A file that the user renamed has the name that the commit knows.
    await writeFile(join(directory, path), text);
    await run('mv', path, 'renamed.txt');
    context.expect(await compare(undefined, 'renamed.txt')).toEqual([[1, 20, 1, path]]);
  });

  it('knows the commits of the lines that a merge brings, before it is over', async (context) => {
    const { git, run } = await makeRepository('conflict', context);
    const head = await run('rev-parse', 'main');
    await context.expect(run('merge', 'feature/discount')).rejects.toThrow();
    const groups = await readChanges(git, 'price.js', head, undefined);
    context.expect(read(groups)).toEqual([
      [undefined, 1, 1],
      ['Raise the price', 2, 1],
      [undefined, 3, 1],
      ['Add a discount', 4, 1],
      [undefined, 5, 1],
    ]);
    const [theirs] = groups.filter(({ start }) => start === 4);
    context.expect(theirs?.commit).toMatchObject({
      author: 'Luc',
      hash: await run('rev-parse', 'feature/discount'),
    });
  });

  it('fails for a file that the commit does not have, whatever its name', async (context) => {
    const { directory, git, run } = await makeRepository('rename', context);
    const head = await run('rev-parse', 'main');
    await writeFile(join(directory, 'new.txt'), 'New\n');
    await context.expect(readBlame(git, 'new.txt', head)).rejects.toThrow(/no such path/);
    await context
      .expect(readChanges(git, 'new.txt', head, undefined))
      .rejects.toThrow(/no such path/);
    await context
      .expect(readChanges(git, 'missing.txt', head, 'New\n'))
      .rejects.toThrow(/no such path/);

    // Names that Git would read as something else, if they did not come last.
    for (const name of ['--output=stolen.txt', '-L1,1', '--contents', 'HEAD', '../stolen.txt']) {
      await context.expect(readBlame(git, name, head)).rejects.toThrow();
      await context.expect(readChanges(git, name, head, undefined)).rejects.toThrow();
    }
    // Only a full hash is a commit: any other text could be an option of Git.
    for (const name of [
      'main',
      'HEAD',
      head.slice(0, 12),
      '--output=stolen.txt',
      '--contents',
      '',
    ]) {
      const refused = /only on the full hash/;
      await context.expect(readBlame(git, path, name)).rejects.toThrow(refused);
      await context.expect(readChanges(git, path, name, undefined)).rejects.toThrow(refused);
      const lines = { from: 1, to: 1, commit: name };
      await context.expect(findLines(git, path, lines, undefined)).rejects.toThrow(refused);
    }
    context.expect(await run('status', '--porcelain')).toBe('?? new.txt');
    context.expect((await readdir(directory)).includes('stolen.txt')).toBe(false);
    context.expect((await readdir(join(directory, '..'))).includes('stolen.txt')).toBe(false);
  });

  it('stops when it is no longer wanted', async (context) => {
    const { git, run } = await makeRepository('rename', context);
    const head = await run('rev-parse', 'main');
    const reading = new AbortController();
    const blame = readBlame(git, path, head, reading.signal);
    const changes = readChanges(git, path, head, undefined, reading.signal);
    reading.abort();
    await context.expect(blame).rejects.toThrow(/abort/i);
    await context.expect(changes).rejects.toThrow(/abort/i);
  });

  it('finds where a commit has the lines of an editor', async (context) => {
    const { directory, git, run } = await makeRepository('rename', context);
    const head = await run('rev-parse', 'main');
    const find = (from: number, to: number, contents?: string, file = path, commit = head) =>
      findLines(git, file, { from, to, commit }, contents);
    const lines = (from: number, to: number, file = path, commit = head) => ({
      path: file,
      lines: { from, to, commit },
    });

    context.expect(await find(9, 11)).toEqual(lines(9, 11));
    context.expect(await find(20, 20)).toEqual(lines(20, 20));
    await context.expect(find(21, 21)).rejects.toThrow(/has only 20 lines/);

    // Two lines came before them on the disk.
    await writeFile(join(directory, path), `New first\nNew second\n${text}`);
    context.expect(await find(11, 13)).toEqual(lines(9, 11));
    // Only those that the commit has: the first ones are new.
    context.expect(await find(1, 4)).toEqual(lines(1, 2));
    context.expect(await find(1, 2)).toBeUndefined();

    // What the editor has, and did not save.
    const contents = text.replace('Line 3\n', 'Line three\nLine 3 and a half\n');
    context.expect(await find(5, 6, contents)).toEqual(lines(4, 5));
    context.expect(await find(3, 4, contents)).toBeUndefined();
    // A line of the commit is missing between those that the user selected.
    context.expect(await find(2, 5, contents)).toEqual(lines(2, 4));

    // A file that was renamed since the commit has the name that it had there.
    await writeFile(join(directory, path), text);
    await run('mv', path, 'renamed.txt');
    context.expect(await find(10, 10, undefined, 'renamed.txt')).toEqual(lines(10, 10));

    // An older commit: it has its own lines, under the name that the file had then.
    await run('mv', 'renamed.txt', path);
    const previous = await run('rev-parse', 'main~1');
    context
      .expect(await find(9, 11, undefined, path, previous))
      .toEqual(lines(9, 11, 'docs/notes.txt', previous));
    context.expect(await find(10, 10, undefined, path, previous)).toBeUndefined();
  });
});
