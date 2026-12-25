import { describe, expect, it } from 'vitest';
import { hashOf, readHistory, usual } from '../../bench/page/commits.ts';
import type { HostMessage } from '../../src/protocol.ts';
import { chooseRow, compareRows } from '../../webview/comparison.ts';

const disk = 'workingTree';
const { commits } = readHistory({ ...usual, count: 5 }) as Extract<
  HostMessage,
  { type: 'history' }
>;

describe('chooseRow', () => {
  const alone = { anchor: 'a', other: undefined };
  const two = { anchor: 'a', other: 'b' };

  it.each([
    ['only', 'c', two, { anchor: 'c', other: undefined }],
    ['toggle', 'b', alone, two],
    ['toggle', 'a', alone, alone],
    ['toggle', 'b', two, alone],
    ['toggle', 'a', two, { anchor: 'b', other: undefined }],
    ['toggle', 'c', two, { anchor: 'a', other: 'c' }],
    ['extend', 'c', two, { anchor: 'a', other: 'c' }],
    ['extend', 'a', two, alone],
  ] as const)('%s on %s from %j', (gesture, row, choice, expected) => {
    expect(chooseRow(row, gesture, choice)).toEqual(expected);
  });
});

describe('compareRows', () => {
  it.each([
    ['two commits', hashOf(1), hashOf(3), hashOf(3), hashOf(1)],
    ['a commit and the disk', disk, hashOf(0), hashOf(0), disk],
    ['a commit that is not loaded', hashOf(50), hashOf(3), hashOf(50), hashOf(3)],
  ])('starts with the oldest of %s', (_case, one, other, before, after) => {
    const expected = { before, after, sinceFork: false };
    expect(compareRows(one, other, commits)).toEqual(expected);
    expect(compareRows(other, one, commits)).toEqual(expected);
  });
});
