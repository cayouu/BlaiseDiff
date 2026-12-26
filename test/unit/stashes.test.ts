import { describe, expect, it } from 'vitest';
import { parseStashes } from '../../src/core/stashes.ts';

const base = 'f1a36757dddd56f19f7914a7380974917c0c8f4a';
const staged = '9ab809a30e8a05fd21dc4038fc8c5b033ec4d23b';
const untracked = 'e21ff7ed6b5f455986b5d653664a8cfd58429df9';
const last = '2385624642cbe35cfe7933a0fab86d46373de241';
const second = '4ad5856165ddbe2f5b530311b98f6fe9d1985f27';
const first = 'bca1e4c47219419781ada3806b57539a81e197c5';

/** Writes stashes the way Git does. */
const write = (...stashes: string[][]) =>
  stashes.map((fields) => `${fields.join('\0')}\0`).join('');

const stash = (said: string, parents = `${base} ${staged}`) => [
  ...[last, parents, 'Ana', '1767625200'],
  said,
];

describe('parseStashes', () => {
  it('reads the stashes in their order, with where the user was', () => {
    const output = write(
      [last, `${base} ${staged}`, 'Ana', '1767632400', 'On (no branch): two lines'],
      [second, `${base} ${staged} ${untracked}`, 'Ana', '1767628800', 'On feat/x: Try: a thing'],
      [first, `${base} ${staged}`, 'Ana', '1767625200', 'WIP on main: f1a3675 Start the project'],
    );
    const common = { base, untracked: undefined, author: 'Ana' };
    expect(parseStashes(output)).toEqual([
      {
        ...common,
        index: 0,
        hash: last,
        message: 'two lines',
        branch: undefined,
        date: 1767632400,
      },
      {
        ...common,
        index: 1,
        hash: second,
        untracked,
        message: 'Try: a thing',
        branch: 'feat/x',
        date: 1767628800,
      },
      {
        ...common,
        index: 2,
        hash: first,
        // Without a message, what Git writes tells the commit.
        message: 'WIP on main: f1a3675 Start the project',
        branch: 'main',
        date: 1767625200,
      },
    ]);
  });

  it('finds nothing when there is no stash', () => {
    expect(parseStashes('')).toEqual([]);
  });

  it.each([
    ['', '', undefined],
    ['On main: ', '', 'main'],
    ['autostash', 'autostash', undefined],
    ['Created via "git stash store".', 'Created via "git stash store".', undefined],
  ])('accepts the words of another program: %j', (said, message, branch) => {
    expect(parseStashes(write(stash(said)))).toMatchObject([{ message, branch }]);
  });

  it('leaves out what is not a stash, and keeps the numbers of the others', () => {
    const output = write(
      stash('By hand', base),
      stash('Without parent', ''),
      stash('On main: Try'),
    );
    expect(parseStashes(output)).toMatchObject([{ index: 2, message: 'Try' }]);
  });
});
