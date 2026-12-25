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
  const dayAndYear = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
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
