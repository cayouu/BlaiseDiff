import en from '../../l10n/en.json' with { type: 'json' };
import es from '../../l10n/es.json' with { type: 'json' };
import fr from '../../l10n/fr.json' with { type: 'json' };
import ja from '../../l10n/ja.json' with { type: 'json' };
import zhCn from '../../l10n/zh-cn.json' with { type: 'json' };

type PluralForms = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;

/** English is the reference: every language must provide the same messages. */
type Dictionary = {
  [Key in keyof typeof en]: (typeof en)[Key] extends string ? string : PluralForms;
};

/** By the name that VS Code gives to the language, in lower case. */
export const dictionaries = { en, es, fr, ja, 'zh-cn': zhCn } satisfies Record<string, Dictionary>;

export type Locale = keyof typeof dictionaries;

const directions: Record<Locale, 'ltr' | 'rtl'> = {
  en: 'ltr',
  es: 'ltr',
  fr: 'ltr',
  ja: 'ltr',
  'zh-cn': 'ltr',
};

export function textDirection(locale: Locale): 'ltr' | 'rtl' {
  return directions[locale];
}

/** Finds the closest language that BlaiseDiff speaks: `fr-CA` gives `fr`, an unknown one gives `en`. */
export function resolveLocale(language: string): Locale {
  const tag = language.toLowerCase();
  const [base = ''] = tag.split('-', 1);
  // Taiwan, Hong Kong and Macao write Chinese in the other script, with other words.
  if (base === 'zh') return /-(hant|tw|hk|mo)\b/.test(tag) ? 'en' : 'zh-cn';
  return isLocale(base) ? base : 'en';
}

function isLocale(value: string): value is Locale {
  return Object.hasOwn(dictionaries, value);
}

type MessageKey = keyof Dictionary;
type PluralKey = { [Key in MessageKey]: Dictionary[Key] extends string ? never : Key }[MessageKey];
type Params = Readonly<Record<string, string | number>>;

/** Gives a message in the user's language. A message with plural forms needs a `count`. */
export interface Translate {
  (key: PluralKey, params: Params & { count: number }): string;
  (key: Exclude<MessageKey, PluralKey>, params?: Params): string;
}

export function createTranslator(locale: Locale): Translate {
  const dictionary: Dictionary = dictionaries[locale];
  const plurals = new Intl.PluralRules(locale);
  const numbers = new Intl.NumberFormat(locale);

  return (key: MessageKey, params: Params = {}): string => {
    const message: string | PluralForms = dictionary[key];
    const template =
      typeof message === 'string'
        ? message
        : (message[plurals.select(Number(params['count']))] ?? message.other);

    return template.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
      const value = params[name];
      if (value === undefined) return placeholder;
      return typeof value === 'number' ? numbers.format(value) : value;
    });
  };
}
