import { describe, expect, it } from 'vitest';
import {
  canBeSame,
  findSource,
  parseDifferences,
  type Difference,
} from '../../src/core/comparison.ts';
import { WORKING_TREE } from '../../src/protocol.ts';

const none = '0'.repeat(40);
const old = '6ce15eeeb5c4720bed217adb1a3d5ff0a1a46418';
const recent = '26d39c43fe474f0708a1a121989bf8387857c88d';

/** Writes fields the way Git does with `-z`. */
const write = (...fields: string[]) => fields.map((field) => `${field}\0`).join('');

const version = (path: string, hash: string, mode = '100644') => ({
  path,
  hash,
  isSubmodule: false,
  mode,
});

describe('parseDifferences', () => {
  it('reads new, changed and deleted files', () => {
    const output = write(
      ...[`:000000 100644 ${none} ${recent} A`, 'src/new.ts'],
      ...[`:100644 100755 ${old} ${recent} M`, 'src/total.ts'],
      ...[`:100644 000000 ${old} ${none} D`, 'src/old.ts'],
      ...['12\t0\tsrc/new.ts', '3\t1\tsrc/total.ts', '0\t40\tsrc/old.ts'],
    );
    expect(parseDifferences(output)).toEqual([
      {
        file: { path: 'src/new.ts', status: 'added', lines: { added: 12, removed: 0 } },
        after: version('src/new.ts', recent),
      },
      {
        file: { path: 'src/total.ts', status: 'modified', lines: { added: 3, removed: 1 } },
        before: version('src/total.ts', old),
        after: version('src/total.ts', recent, '100755'),
      },
      {
        file: { path: 'src/old.ts', status: 'deleted', lines: { added: 0, removed: 40 } },
        before: version('src/old.ts', old),
      },
    ]);
  });

  it('follows a renamed file, even binary', () => {
    const output = write(
      ...[`:100644 100644 ${old} ${recent} R094`, 'notes.txt', 'docs/été 2026.txt'],
      ...[`:100644 100644 ${old} ${recent} R087`, 'logo.png', 'images/logo.png'],
      ...['1\t1\t', 'notes.txt', 'docs/été 2026.txt'],
      ...['-\t-\t', 'logo.png', 'images/logo.png'],
    );
    expect(parseDifferences(output)).toEqual([
      {
        file: {
          path: 'docs/été 2026.txt',
          from: 'notes.txt',
          status: 'renamed',
          lines: { added: 1, removed: 1 },
        },
        before: version('notes.txt', old),
        after: version('docs/été 2026.txt', recent),
      },
      {
        file: { path: 'images/logo.png', from: 'logo.png', status: 'renamed' },
        before: version('logo.png', old),
        after: version('images/logo.png', recent),
      },
    ]);
  });

  it('does not count the lines of a binary file', () => {
    const output = write(`:100644 100644 ${old} ${recent} M`, 'logo.png', '-\t-\tlogo.png');
    expect(parseDifferences(output)[0]?.file.lines).toBeUndefined();
  });

  it('recognises a submodule, and a file that becomes a link', () => {
    const output = write(
      ...[`:160000 160000 ${old} ${recent} M`, 'lib'],
      ...[`:100644 120000 ${old} ${recent} T`, 'link'],
      ...['1\t1\tlib', '1\t2\tlink'],
    );
    expect(parseDifferences(output)).toMatchObject([
      { file: { status: 'modified' }, after: { path: 'lib', isSubmodule: true } },
      { file: { status: 'typeChanged' }, after: { path: 'link', isSubmodule: false } },
    ]);
  });

  it.each([':colon', 'tab\there.txt', 'line\nbreak', '"quotes"', '1\t2\tnumbers', '-\t-\t'])(
    'accepts any name: %j',
    (path) => {
      const output = write(`:000000 100644 ${none} ${recent} A`, path, `5\t0\t${path}`);
      expect(parseDifferences(output)).toMatchObject([{ file: { path, lines: { added: 5 } } }]);
    },
  );

  it('finds nothing between two identical commits', () => {
    expect(parseDifferences('')).toEqual([]);
  });
});

describe('findSource', () => {
  it.each([
    ['modified', 'after', 'before'],
    ['renamed', 'after', 'before'],
    ['added', 'after', undefined],
    // In a stash: Git has it.
    ['untracked', 'after', undefined],
    // The commit no longer has it, and neither does the disk.
    ['deleted', 'before', 'before'],
  ] as const)('of a file that is %s', (status, ofCommit, ofDisk) => {
    expect(findSource({ status }, recent)).toBe(ofCommit);
    expect(findSource({ status }, WORKING_TREE)).toBe(ofDisk);
  });
});

describe('canBeSame', () => {
  const lines = { added: 1, removed: 1 };
  const change = (path: string, hash: string, of: Partial<Difference['file']> = {}) => ({
    file: { path, from: undefined, status: 'modified' as const, lines, ...of },
    before: version(path, none),
    after: version(path, hash),
  });
  const text = change('a.txt', old);
  const image = change('logo.png', old, { lines: undefined });

  it('leaves the lines to their patches', () => {
    expect(canBeSame([text, image], [image, change('a.txt', recent)])).toBe(true);
  });

  it('looks at what a patch may not tell', () => {
    expect(canBeSame([image], [change('logo.png', recent, { lines: undefined })])).toBe(false);
    const library = (hash: string) => {
      const { after, ...others } = change('lib', hash);
      return { ...others, after: { ...after, isSubmodule: true, mode: '160000' } };
    };
    expect(canBeSame([library(old)], [library(old)])).toBe(true);
    expect(canBeSame([library(old)], [library(recent)])).toBe(false);
  });

  it('knows other files, or another change of the same ones', () => {
    expect(canBeSame([text], [text, image])).toBe(false);
    expect(canBeSame([text], [image])).toBe(false);
    expect(canBeSame([text], [change('a.txt', old, { status: 'added' })])).toBe(false);
    const program = { ...text, after: version('a.txt', old, '100755') };
    expect(canBeSame([text], [program])).toBe(false);
  });
});
