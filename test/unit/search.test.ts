import { describe, expect, it } from 'vitest';
import { clean, createMatcher, everything } from '../../src/core/search.ts';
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
  ...everything,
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

  it('is found in Japanese and in Chinese, whatever the width of the letters', () => {
    const japanese = { ...commit, subject: 'カートのバグを修正 (CSS)', author: '山田 太郎' };
    expect(isSought({ text: 'バグ' }, japanese)).toBe(true);
    // An input method also writes wide letters and wide spaces, and old files have narrow kana.
    expect(isSought({ text: 'ＣＳＳ\u3000山田' }, japanese)).toBe(true);
    expect(isSought({ text: 'ﾊﾞｸﾞ' }, japanese)).toBe(true);
    // These marks are not accents: they make other letters.
    expect(isSought({ text: 'ハク' }, japanese)).toBe(false);
    expect(isSought({ text: 'パグ' }, japanese)).toBe(false);

    const chinese = { ...commit, subject: '修复购物车总价' };
    expect(isSought({ text: '购物车' }, chinese)).toBe(true);
    expect(isSought({ text: '购物袋' }, chinese)).toBe(false);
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

  it('can be from a day to another one, by the date that the list shows', () => {
    const dated = { ...commit, date: 1000 };
    expect(isSought({ since: 1000 }, dated)).toBe(true);
    expect(isSought({ since: 1001 }, dated)).toBe(false);
    expect(isSought({ until: 1001 }, dated)).toBe(true);
    expect(isSought({ until: 1000 }, dated)).toBe(false);
    expect(isSought({ since: 900, until: 1100, text: 'refund' }, dated)).toBe(false);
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
    expect(clean(look({ text: '  ', author: '', path: '', lines: undefined }))).toBeUndefined();
  });

  it('keeps the text as the user typed it', () => {
    expect(clean(look({ text: 'total ' }))).toEqual(look({ text: 'total ' }));
    expect(clean(look({ text: ' ', path: 'src' }))).toEqual(look({ text: ' ', path: 'src' }));
  });

  it('keeps the lines of a file, from the first one to a later one', () => {
    const commit = 'a'.repeat(40);
    const lines = { from: 3, to: 3, commit };
    expect(clean(look({ path: 'src/cart.ts', lines }))).toEqual(
      look({ path: 'src/cart.ts', lines }),
    );
    // Lines are those of a file.
    expect(clean(look({ text: 'total', lines }))).toEqual(look({ text: 'total' }));
    expect(clean(look({ lines }))).toBeUndefined();
    // Git would take something else for a regular expression, or for the end of the file.
    for (const wrong of [
      { from: 0, to: 3, commit },
      { from: 4, to: 3, commit },
    ]) {
      expect(clean(look({ path: 'src/cart.ts', lines: wrong }))).toEqual(
        look({ path: 'src/cart.ts' }),
      );
    }
  });

  it('keeps a text and dates, but not lines with a text', () => {
    const lines = { from: 3, to: 5, commit: 'a'.repeat(40) };
    expect(clean(look({ content: ' tax' }))).toEqual(look({ content: ' tax' }));
    expect(clean(look({ content: '  ' }))).toBeUndefined();
    expect(clean(look({ since: 0 }))).toEqual(look({ since: 0 }));
    expect(clean(look({ path: 'src/cart.ts', lines, content: 'tax' }))).toEqual(
      look({ path: 'src/cart.ts', content: 'tax' }),
    );
  });

  it('leaves out what does not belong to a search', () => {
    const message = { type: 'search', repository: 'shop', ...look({ author: 'Léa Dupont' }) };
    expect(clean(message)).toEqual(look({ author: 'Léa Dupont' }));
  });
});
