import { describe, expect, it } from 'vitest';
import { annotate, findLine, findOrigin, originOf, parseBlame } from '../../src/core/blame.ts';
import { createTranslator } from '../../src/core/i18n.ts';

const first = '271a3e7a91d2ac11dbdbb06d4b5fbdb7bfb37ebf';
const last = 'd70ee2ad1e83babaf958caa9b1df5bd3c17ce5ea';
const none = '0'.repeat(40);

/** What Git writes for a file of thirteen lines, whose first and sixth ones are not committed. */
const output = [
  `${none} 1 1 1`,
  'author Not Committed Yet',
  'author-mail <not.committed.yet>',
  'author-time 1798240893',
  'author-tz +0100',
  'committer Not Committed Yet',
  'committer-mail <not.committed.yet>',
  'committer-time 1798240893',
  'committer-tz +0100',
  'summary Version of docs/été 2026.txt from docs/été 2026.txt',
  `previous ${last} docs/été 2026.txt`,
  'filename docs/été 2026.txt',
  `${none} 6 6 1`,
  `previous ${last} docs/été 2026.txt`,
  'filename docs/été 2026.txt',
  `${last} 10 11 1`,
  'author Léa Dupont',
  'author-mail <lea@example.com>',
  'author-time 1767610800',
  'author-tz +0100',
  'committer Ana',
  'committer-mail <ana@example.com>',
  'committer-time 1767614400',
  'committer-tz +0100',
  'summary Rename and change the notes',
  `previous ${first} docs/notes.txt`,
  'filename docs/été 2026.txt',
  `${first} 1 2 4`,
  'author Ana',
  'author-mail <ana@example.com>',
  'author-time 1767603600',
  'author-tz +0100',
  'committer Ana',
  'committer-mail <ana@example.com>',
  'committer-time 1767603600',
  'committer-tz +0100',
  `summary ${first} 1 2 3`,
  'boundary',
  'filename notes.txt',
  `${first} 6 7 4`,
  'filename notes.txt',
  `${first} 11 12 2`,
  'filename "a \\"quoted\\" name.txt"',
  '',
].join('\n');

describe('parseBlame', () => {
  const groups = parseBlame(output);

  it('reads the commit of each group of lines', () => {
    expect(groups.map(({ commit, start, count }) => [commit?.hash, start, count])).toEqual([
      [undefined, 1, 1],
      [undefined, 6, 1],
      [last, 11, 1],
      [first, 2, 4],
      [first, 7, 4],
      [first, 12, 2],
    ]);
    expect(groups[2]?.commit).toEqual({
      hash: last,
      author: 'Léa Dupont',
      date: 1767610800,
      subject: 'Rename and change the notes',
    });
  });

  it('knows a commit that Git only describes once', () => {
    // Its subject looks like the first line of a group.
    const described = { hash: first, author: 'Ana', date: 1767603600, subject: `${first} 1 2 3` };
    expect(groups[3]?.commit).toEqual(described);
    expect(groups[4]?.commit).toEqual(described);
  });

  it('reads where the commit has the lines', () => {
    expect(groups.map(({ origin }) => origin)).toEqual([
      { start: 1, path: 'docs/été 2026.txt' },
      { start: 6, path: 'docs/été 2026.txt' },
      { start: 10, path: 'docs/été 2026.txt' },
      { start: 1, path: 'notes.txt' },
      { start: 6, path: 'notes.txt' },
      // Git quoted the name: it could be read, but such a name is too rare to be worth it.
      { start: 11, path: undefined },
    ]);
  });

  it('reads nothing where Git says nothing', () => {
    expect(parseBlame('')).toEqual([]);
    expect(parseBlame('fatal: no such path\n')).toEqual([]);
  });

  it('finds the group of a line', () => {
    expect(findLine(groups, 1)?.commit).toBeUndefined();
    expect(findLine(groups, 1)?.start).toBe(1);
    expect(findLine(groups, 5)?.commit?.hash).toBe(first);
    expect(findLine(groups, 11)?.commit?.hash).toBe(last);
    expect(findLine(groups, 13)?.start).toBe(12);
    expect(findLine(groups, 14)).toBeUndefined();
    expect(findLine(groups, 0)).toBeUndefined();
  });

  it('finds where the commit of a line has it', () => {
    const at = (line: number) => {
      const lines = findLine(groups, line);
      return lines && originOf(lines, line);
    };
    // A new line came before the first ones, and another one before the seventh.
    expect([2, 5, 7, 10, 11, 13].map(at)).toEqual([1, 4, 6, 9, 10, 12]);
  });

  it('finds where a commit has its lines, from the first one to the last one', () => {
    expect(findOrigin(groups, first)).toEqual({ path: 'notes.txt', from: 1, to: 12 });
    expect(findOrigin(groups, last)).toEqual({ path: 'docs/été 2026.txt', from: 10, to: 10 });
    expect(findOrigin(groups, none)).toBeUndefined();
    expect(findOrigin(groups, 'a'.repeat(40))).toBeUndefined();
  });
});

describe('annotate', () => {
  const commit = { hash: last, author: 'Léa Dupont', date: 100, subject: 'Fix the total' };
  const elapsed = (date: number) => `${date} seconds ago`;
  /** Without the marks that keep a text from right to left in its place. */
  const read = (text: string) => text.replace(/[\u2068\u2069]/g, '');

  it('tells who changed the line, when and why', () => {
    const text = annotate(commit, createTranslator('en'), elapsed);
    expect(read(text)).toBe('Léa Dupont, 100 seconds ago • Fix the total');
    expect(text).toContain('\u2068Léa Dupont\u2069');
    expect(text).toContain('\u2068Fix the total\u2069');
  });

  it('tells that a line is not committed yet', () => {
    expect(annotate(undefined, createTranslator('en'), elapsed)).toBe('Not committed yet');
    expect(annotate(undefined, createTranslator('fr'), elapsed)).toBe('Pas encore commité');
  });

  it('cuts a long subject, between two characters', () => {
    const say = (subject: string) =>
      read(annotate({ ...commit, subject }, createTranslator('en'), elapsed)).split(' • ')[1];

    const words = 'The total of the cart was wrong when a discount applied to it twice';
    expect(say(words)).toBe('The total of the cart was wrong when a discount applied to…');
    expect(say(words.slice(0, 60))).toBe(words.slice(0, 60));

    // An emoji is two units long: sixty characters are not sixty units.
    const cut = `${'a'.repeat(58)}😀😀`;
    expect(say(cut)).toBe(cut);
    expect(say(`${cut}b`)).toBe(`${'a'.repeat(58)}😀…`);
    // A family is seven code points, and a letter can carry its accent after it.
    const family = '👨‍👩‍👧‍👦';
    const joined = `${'e\u0301'.repeat(58)}${family}${family}`;
    expect(say(joined)).toBe(joined);
    expect(say(`${joined}!`)).toBe(`${'e\u0301'.repeat(58)}${family}…`);
  });
});
