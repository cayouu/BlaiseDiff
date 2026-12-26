/** Tells how long ago something happened, the way the language does: "3 days ago", "yesterday". */

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The longest ones first. A month and a year have their usual length. */
const units: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * DAY],
  ['month', 30 * DAY],
  ['week', 7 * DAY],
  ['day', DAY],
  ['hour', HOUR],
  ['minute', MINUTE],
];

/** Both dates are in seconds since 1970. */
export function createElapsed(locale: string): (date: number, now: number) => string {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  return (date, now) => {
    // The clock of the one who made the commit may be ahead.
    const seconds = Math.max(0, now - date);
    const found = units.find(([, length]) => seconds >= length);
    if (!found) return format.format(0, 'second');
    const [unit, length] = found;
    return format.format(-Math.floor(seconds / length), unit);
  };
}
