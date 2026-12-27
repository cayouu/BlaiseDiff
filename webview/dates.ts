import type { Locale } from '../src/core/i18n.ts';

/** Writes dates the way the language does. They are given in seconds since 1970. */
export interface Dates {
  /** For a list: the time today, "yesterday", or else the day. */
  short: (seconds: number) => string;
  /** The day and the time. */
  full: (seconds: number) => string;
}

export function createDates(locale: Locale): Dates {
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  // The usual one of Chinese, 2025年11月22日, is as wide as the whole column.
  const dateStyle = locale === 'zh-cn' ? 'short' : 'medium';
  const dayAndYear = new Intl.DateTimeFormat(locale, { dateStyle });
  const dayAndTime = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' });
  const days = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

  return {
    short(seconds) {
      const date = new Date(seconds * 1000);
      const today = new Date();
      if (isSameDay(date, today)) return time.format(date);
      const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
      if (isSameDay(date, yesterday)) return days.format(-1, 'day');
      const isThisYear = date.getFullYear() === today.getFullYear();
      return (isThisYear ? day : dayAndYear).format(date);
    },
    full: (seconds) => dayAndTime.format(seconds * 1000),
  };
}

const isSameDay = (one: Date, other: Date) => one.toDateString() === other.toDateString();

/**
 * When a day such as `2026-12-31` starts where the user is, in seconds since 1970, or the one that
 * comes `shift` days later. Missing for what is not a day, or for one before 1970.
 */
export function startOfDay(day: string, shift = 0): number | undefined {
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
  if (!(year >= 1970)) return undefined;
  // Not `shift` times 24 hours: some days are shorter than others.
  return Math.max(0, new Date(year, month - 1, date + shift).getTime() / 1000);
}

/** The day that starts at this time or, for the last one, that ends then. */
export function formatDay(time: number | undefined, isLast = false): string {
  if (time === undefined) return '';
  const date = new Date((isLast ? time - 1 : time) * 1000);
  const pad = (value: number, length: number) => String(value).padStart(length, '0');
  const [year, month, day] = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}
