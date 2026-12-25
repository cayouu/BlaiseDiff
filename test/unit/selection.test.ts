import { describe, expect, it } from 'vitest';
import { follow, goTo, selectAll, type Selection } from '../../webview/selection.ts';

const files = ['a', 'b', 'c', 'd', 'e'];
const go = (path: string, gesture: 'only' | 'toggle' | 'extend', selection?: Selection) =>
  goTo(path, gesture, 'unstaged', files, selection);
const paths = (selection: Selection | undefined) => [...(selection?.paths ?? [])].sort().join('');

describe('goTo', () => {
  it('selects a single file', () => {
    const selection = go('d', 'only', go('b', 'only'));
    expect(selection).toMatchObject({ group: 'unstaged', active: 'd', anchor: 'd' });
    expect(paths(selection)).toBe('d');
  });

  it('adds a file and takes it out', () => {
    const two = go('d', 'toggle', go('b', 'only'));
    expect(paths(two)).toBe('bd');
    expect(paths(go('b', 'toggle', two))).toBe('d');
  });

  it('extends up and down from the same file', () => {
    const down = go('d', 'extend', go('b', 'only'));
    expect(paths(down)).toBe('bcd');
    expect(paths(go('a', 'extend', down))).toBe('ab');
  });

  it('starts again in another list', () => {
    const elsewhere = goTo('a', 'only', 'staged', files, undefined);
    expect(paths(go('c', 'toggle', elsewhere))).toBe('c');
    expect(paths(go('c', 'extend', elsewhere))).toBe('c');
  });
});

describe('follow', () => {
  it('keeps the files that are still there', () => {
    const selection = follow(selectAll('unstaged', files, 'c'), ['c', 'e', 'f']);
    expect(paths(selection)).toBe('ce');
    expect(selection?.active).toBe('c');
  });

  it('goes to the file that takes the place of the active one', () => {
    const selection = follow(go('c', 'only'), ['a', 'b', 'd', 'e']);
    expect(selection?.active).toBe('d');
    expect(paths(selection)).toBe('');
  });

  it('goes to the last file when the end of the list is gone', () => {
    expect(follow(go('e', 'only'), ['a', 'b'])?.active).toBe('b');
  });

  it('has nothing left in an empty list', () => {
    expect(follow(go('c', 'only'), [])).toBeUndefined();
  });
});
