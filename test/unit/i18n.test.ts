import { describe, expect, it } from 'vitest';
import { createTranslator, dictionaries, resolveLocale } from '../../src/core/i18n.ts';

describe('resolveLocale', () => {
  it.each([
    ['en', 'en'],
    ['fr', 'fr'],
    ['fr-CA', 'fr'],
    ['FR', 'fr'],
    ['es', 'es'],
    // Latin America has the same texts.
    ['es-419', 'es'],
    ['es-MX', 'es'],
    ['ja', 'ja'],
    ['ja-JP', 'ja'],
    // What VS Code says for simplified Chinese, then for the traditional one.
    ['zh-cn', 'zh-cn'],
    ['zh-tw', 'en'],
    ['zh', 'zh-cn'],
    ['zh-Hans', 'zh-cn'],
    ['zh-SG', 'zh-cn'],
    ['zh-Hant', 'en'],
    ['zh-Hant-HK', 'en'],
    ['zh-HK', 'en'],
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
    expect(en('delete.files', { count: 0 })).toBe('Delete 0 files?');
    expect(en('delete.files', { count: 1 })).toBe('Delete 1 file?');
    expect(en('delete.files', { count: 2 })).toBe('Delete 2 files?');

    const fr = createTranslator('fr');
    expect(fr('delete.files', { count: 0 })).toBe('Supprimer 0 fichier\u202f?');
    expect(fr('delete.files', { count: 1 })).toBe('Supprimer 1 fichier\u202f?');
    expect(fr('delete.files', { count: 2 })).toBe('Supprimer 2 fichiers\u202f?');

    const es = createTranslator('es');
    expect(es('delete.files', { count: 0 })).toBe('¿Desea eliminar 0 archivos?');
    expect(es('delete.files', { count: 1 })).toBe('¿Desea eliminar 1 archivo?');
    expect(es('delete.files', { count: 2 })).toBe('¿Desea eliminar 2 archivos?');

    // Japanese and Chinese have one form for every number.
    const ja = createTranslator('ja');
    expect(ja('delete.files', { count: 1 })).toBe('1 個のファイルを削除しますか?');
    const zhCn = createTranslator('zh-cn');
    expect(zhCn('delete.files', { count: 1_000 })).toBe('要删除 1,000 个文件吗？');
  });

  it('writes numbers the way the language does', () => {
    const en = createTranslator('en');
    expect(en('delete.files', { count: 1_000_000 })).toBe('Delete 1,000,000 files?');

    const fr = createTranslator('fr');
    expect(fr('delete.files', { count: 1_000_000 })).toBe(
      'Supprimer 1\u202f000\u202f000 de fichiers\u202f?',
    );

    const es = createTranslator('es');
    expect(es('delete.files', { count: 1_000_000 })).toBe('¿Desea eliminar 1.000.000 de archivos?');
  });

  it('leaves the text that it inserts as it is', () => {
    const en = createTranslator('en');
    expect(en('discard.file', { name: '{name} $& <b>.txt' })).toBe(
      'Discard the changes in “{name} $& <b>.txt”?',
    );
  });
});

type Message = string | Record<string, string>;

/** Its plural forms, by category. A message without plural only has `other`. */
const forms = (message: Message) => (typeof message === 'string' ? { other: message } : message);
const placeholders = (text = '') => [...text.matchAll(/\{\w+\}/g)].map(String);

describe.each(Object.entries(dictionaries))('the "%s" dictionary', (locale, dictionary) => {
  const messages = Object.entries<Message>(dictionary);
  const reference = new Map(Object.entries<Message>(dictionaries.en));

  it('has the messages of the English one', () => {
    expect(messages.map(([key]) => key).sort()).toEqual([...reference.keys()].sort());
  });

  it('has every plural form of the language', () => {
    const { pluralCategories } = new Intl.PluralRules(locale).resolvedOptions();
    for (const [key, message] of messages) {
      if (typeof message === 'string') continue;
      expect(Object.keys(message).sort(), key).toEqual([...pluralCategories].sort());
    }
  });

  it('has the placeholders of the English one', () => {
    for (const [key, message] of messages) {
      const expected = placeholders(forms(reference.get(key) ?? '')['other']);
      for (const [category, form] of Object.entries(forms(message))) {
        // "Stage this file" does not need to give the number.
        const optional = category === 'one' ? ['{count}'] : [];
        expect(new Set([...placeholders(form), ...optional]), `${key}, ${category}`).toEqual(
          new Set([...expected, ...optional]),
        );
      }
    }
  });
});
