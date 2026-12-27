import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDates, formatDay, startOfDay } from '../../webview/dates.ts';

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

it('writes the day of another year in few characters, in Japanese and in Chinese', () => {
  const date = seconds(2025, 11, 12, 10, 0);
  expect(createDates('ja').short(date)).toBe('2025/12/12');
  expect(createDates('zh-cn').short(date)).toBe('2025/12/12');
});

it('knows what yesterday was on the first day of the year', () => {
  vi.setSystemTime(new Date(2027, 0, 1, 9, 0));
  expect(createDates('fr').short(seconds(2026, 11, 31, 18, 0))).toBe('hier');
});

it('writes the day and the time', () => {
  expect(createDates('fr').full(seconds(2026, 11, 14, 8, 5))).toBe('14 décembre 2026 à 08:05');
});

it('knows when a day starts and when it ends, where the user is', () => {
  const start = seconds(2026, 2, 29, 0, 0);
  expect(startOfDay('2026-03-29')).toBe(start);
  expect(formatDay(start)).toBe('2026-03-29');
  // In many places, this day has 23 hours.
  const end = seconds(2026, 2, 30, 0, 0);
  expect(startOfDay('2026-03-29', 1)).toBe(end);
  expect(formatDay(end, true)).toBe('2026-03-29');
  expect(startOfDay('2026-12-31', 1)).toBe(seconds(2027, 0, 1, 0, 0));
});

it('has no day before the user has typed all of it', () => {
  for (const day of ['', '0002-12-01', '0202-12-01', '1969-12-31']) {
    expect(startOfDay(day)).toBeUndefined();
  }
  expect(formatDay(undefined)).toBe('');
});
