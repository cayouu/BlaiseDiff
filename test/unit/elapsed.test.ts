import { expect, it } from 'vitest';
import { createElapsed } from '../../src/core/elapsed.ts';

const now = 1_800_000_000;
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

it.each([
  [0, 'now', 'maintenant'],
  [59, 'now', 'maintenant'],
  [MINUTE, '1 minute ago', 'il y a 1 minute'],
  [HOUR - 1, '59 minutes ago', 'il y a 59 minutes'],
  [HOUR, '1 hour ago', 'il y a 1 heure'],
  [DAY - 1, '23 hours ago', 'il y a 23 heures'],
  [DAY, 'yesterday', 'hier'],
  [3 * DAY, '3 days ago', 'il y a 3 jours'],
  [7 * DAY, 'last week', 'la semaine dernière'],
  [29 * DAY, '4 weeks ago', 'il y a 4 semaines'],
  [30 * DAY, 'last month', 'le mois dernier'],
  [364 * DAY, '12 months ago', 'il y a 12 mois'],
  [365 * DAY, 'last year', 'l’année dernière'],
  [3 * 365 * DAY, '3 years ago', 'il y a 3 ans'],
])('tells how long ago %i seconds were', (seconds, english, french) => {
  expect(createElapsed('en')(now - seconds, now)).toBe(english);
  expect(createElapsed('fr')(now - seconds, now)).toBe(french);
});

it('takes a date in the future for now: a clock was ahead', () => {
  expect(createElapsed('en')(now + DAY, now)).toBe('now');
});
