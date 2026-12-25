import { describe, expect, it } from 'vitest';
import { createTranslator, dictionaries, resolveLocale } from '../../src/core/i18n.ts';

describe('resolveLocale', () => {
  it.each([
    ['en', 'en'],
    ['fr', 'fr'],
    ['fr-CA', 'fr'],
    ['FR', 'fr'],
    ['de', 'en'],
    ['', 'en'],
    ['constructor', 'en'],
  ])('turns "%s" into "%s"', (language, expected) => {
    expect(resolveLocale(language)).toBe(expected);
  });
});

describe('createTranslator', () => {
  it('picks the plural form of the language', () => {
    const en = createTranslator('en');
    expect(en('repositories.count', { count: 0 })).toBe('0 Git repositories open');
    expect(en('repositories.count', { count: 1 })).toBe('1 Git repository open');
    expect(en('repositories.count', { count: 2 })).toBe('2 Git repositories open');

    const fr = createTranslator('fr');
    expect(fr('repositories.count', { count: 0 })).toBe('0 dépôt Git ouvert');
    expect(fr('repositories.count', { count: 1 })).toBe('1 dépôt Git ouvert');
    expect(fr('repositories.count', { count: 2 })).toBe('2 dépôts Git ouverts');
  });

  it('writes numbers the way the language does', () => {
    const en = createTranslator('en');
    expect(en('repositories.count', { count: 1_000_000 })).toBe('1,000,000 Git repositories open');

    const fr = createTranslator('fr');
    expect(fr('repositories.count', { count: 1_000_000 })).toBe(
      '1\u202f000\u202f000 de dépôts Git ouverts',
    );
  });
});

type Message = string | Record<string, string>;

const forms = (message: Message) =>
  typeof message === 'string' ? [message] : Object.values(message);
const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();

describe.each(Object.entries(dictionaries))('the "%s" dictionary', (locale, dictionary) => {
  const messages = Object.entries<Message>(dictionary);
  const reference = Object.entries<Message>(dictionaries.en);

  it('has the messages of the English one', () => {
    expect(messages.map(([key]) => key).sort()).toEqual(reference.map(([key]) => key).sort());
  });

  it('has every plural form of the language', () => {
    const { pluralCategories } = new Intl.PluralRules(locale).resolvedOptions();
    for (const [key, message] of messages) {
      if (typeof message === 'string') continue;
      expect(Object.keys(message).sort(), key).toEqual([...pluralCategories].sort());
    }
  });

  it('has the placeholders of the English one', () => {
    const expected = new Map(reference.map(([key, message]) => [key, forms(message)[0] ?? '']));
    for (const [key, message] of messages) {
      for (const form of forms(message)) {
        expect(placeholders(form), key).toEqual(placeholders(expected.get(key) ?? ''));
      }
    }
  });
});
