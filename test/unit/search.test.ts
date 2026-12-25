import { describe, expect, it } from 'vitest';
import { clean, createMatcher } from '../../src/core/search.ts';
import type { Commit, Search } from '../../src/protocol.ts';

const commit: Commit = {
  hash: 'c0ffee1234567890c0ffee1234567890c0ffee12',
  parents: [],
  subject: 'Fix the total of the cart',
  author: 'Léa Dupont',
  date: 0,
  labels: [],
};
const body = 'The discount was counted twice.\n\nFound by Zoë.';

const look = (search: Partial<Search>) => ({
  text: '',
  author: undefined,
  path: undefined,
  ...search,
});
const isSought = (search: Partial<Search>, sought = commit) =>
  createMatcher(look(search))(sought, body);

describe('what the user looks for', () => {
  it('is in the subject, in the rest of the message or in the name of the author', () => {
    expect(isSought({ text: 'total' })).toBe(true);
    expect(isSought({ text: 'twice' })).toBe(true);
    expect(isSought({ text: 'dupont' })).toBe(true);
    expect(isSought({ text: 'refund' })).toBe(false);
  });

  it('has every word, wherever each one is', () => {
    expect(isSought({ text: 'cart  discount léa' })).toBe(true);
    expect(isSought({ text: 'cart refund' })).toBe(false);
  });

  it('ignores the case and the accents', () => {
    expect(isSought({ text: 'FIX lea zoe' })).toBe(true);
    expect(isSought({ text: 'Éa' })).toBe(true);
  });

  it('can be the start of the hash, as the list shows it', () => {
    expect(isSought({ text: 'c0ffee1' })).toBe(true);
    expect(isSought({ text: 'C0FFEE1234567890c0ffee1234567890c0ffee12' })).toBe(true);
    // Not its end, and not so few characters that many commits would match by chance.
    expect(isSought({ text: 'ffee12' })).toBe(false);
    expect(isSought({ text: 'c0f' })).toBe(false);
    // A word that looks like a hash can still be a word of the message.
    expect(isSought({ text: 'cafe' }, { ...commit, subject: 'Open the cafe' })).toBe(true);
  });

  it('can be the commits of one author, by their exact name', () => {
    expect(isSought({ author: 'Léa Dupont' })).toBe(true);
    expect(isSought({ author: 'Léa' })).toBe(false);
    expect(isSought({ author: 'léa dupont' })).toBe(false);
    expect(isSought({ author: 'Léa Dupont', text: 'total' })).toBe(true);
    expect(isSought({ author: 'Léa Dupont', text: 'refund' })).toBe(false);
  });

  it('is every commit when there is neither a word nor an author', () => {
    // Git finds by itself the commits that changed a file.
    expect(isSought({ text: '  ', path: 'src/cart.ts' })).toBe(true);
  });
});

describe('clean', () => {
  it('gives nothing when nothing leaves a commit out', () => {
    expect(clean(undefined)).toBeUndefined();
    expect(clean(look({}))).toBeUndefined();
    expect(clean(look({ text: '  ', author: '', path: '' }))).toBeUndefined();
  });

  it('keeps the text as the user typed it', () => {
    expect(clean(look({ text: 'total ' }))).toEqual(look({ text: 'total ' }));
    expect(clean(look({ text: ' ', path: 'src' }))).toEqual(look({ text: ' ', path: 'src' }));
  });

  it('leaves out what does not belong to a search', () => {
    const message = { type: 'search', repository: 'shop', ...look({ author: 'Léa Dupont' }) };
    expect(clean(message)).toEqual(look({ author: 'Léa Dupont' }));
  });
});
