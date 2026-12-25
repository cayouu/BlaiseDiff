import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDates } from '../../webview/dates.ts';

beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 14, 9, 30) }));
afterEach(() => vi.useRealTimers());

const seconds = (...date: [number, number, number, number, number]) =>
  new Date(...date).getTime() / 1000;

it.each([
  ['today', seconds(2026, 11, 14, 8, 5), '08:05', /^8:05\sAM$/],
  ['last night', seconds(2026, 11, 13, 23, 59), 'hier', /^yesterday$/],
  ['the day before', seconds(2026, 11, 12, 23, 59), '12 déc.', /^Dec 12$/],
  ['another year', seconds(2025, 11, 12, 10, 0), '12 déc. 2025', /^Dec 12, 2025$/],
  ['tomorrow, on a machine that is late', seconds(2026, 11, 15, 1, 0), '15 déc.', /^Dec 15$/],
])('writes a short date: %s', (_day, date, french, english) => {
  expect(createDates('fr').short(date)).toBe(french);
  expect(createDates('en').short(date)).toMatch(english);
});

it('knows what yesterday was on the first day of the year', () => {
  vi.setSystemTime(new Date(2027, 0, 1, 9, 0));
  expect(createDates('fr').short(seconds(2026, 11, 31, 18, 0))).toBe('hier');
});

it('writes the day and the time', () => {
  expect(createDates('fr').full(seconds(2026, 11, 14, 8, 5))).toBe('14 décembre 2026 à 08:05');
});
