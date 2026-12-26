/* Sparks: a short bet on starting. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fmtSpan } from '../src/logic/dates.js';
import { parseStart } from '../src/logic/parser.js';
import * as Sparks from '../src/logic/sparks.js';
import * as Stakes from '../src/logic/stakes.js';
import { player } from './player.js';

let n = 0; // different every time, for the ids, but never a surprise
beforeEach(() => vi.spyOn(Math, 'random').mockImplementation(() => 0.5 + (n++ % 1000) / 2500));
afterEach(() => vi.restoreAllMocks());

const MIN = 60000;
const T0 = new Date(2026, 11, 22, 10, 0).getTime();
const spec = { title: 'Write the intro', windowMin: 5 };
const place = (s, now = T0, more) => Sparks.create(s, { ...spec, ...more }, now);
const win = (s, now, more) => {
  const x = place(s, now, more);
  Sparks.start(s, x, now + 1000);
  return x;
};

test('odds start at 80% and follow my record with similar countdowns', () => {
  const s = player();
  expect(Sparks.offer(s, 5).p).toBeCloseTo(0.8);
  win(s, T0);
  expect(Sparks.offer(s, 5).p).toBeCloseTo(5 / 6);
  expect(Sparks.offer(s, 3).p).toBeCloseTo(5 / 6);
  expect(Sparks.offer(s, 10).p).toBeCloseTo(5 / 6);
  expect(Sparks.offer(s, 1).p).toBeCloseTo(0.8);
});

test('a spark suggests half of a normal stake, and I can choose', () => {
  const s = player(),
    { bet, range } = Sparks.offer(s, 5);
  expect([bet.stake, range.min, range.max]).toEqual([18, 10, 60]);
  expect(bet.win).toBe(Math.round(18 * (Stakes.multiplier(s, 0.8) - 1)));
  expect(Sparks.offer(s, 5, { stake: 50 }).bet.stake).toBe(50);
  expect(place(s, T0, { stake: 500 }).bet.stake).toBe(60);
  expect(Stakes.balance(s)).toBe(1140);
});

test('starting in time wins at once', () => {
  const s = player(),
    x = place(s);
  Sparks.start(s, x, T0 + 4 * MIN);
  expect([x.status, x.reason, x.resolvedAt]).toEqual(['won', 'done', T0 + 4 * MIN]);
  expect(s.user.coins).toBe(1200 + x.bet.win);
  expect(x.delta).toBe(x.bet.win);
  expect(s.user.skill).toBeCloseTo(1200 + x.bet.k * (1 - x.bet.p));
  expect(s.user.games).toBeCloseTo(0.5);
  expect(() => Sparks.start(s, x, T0 + 4 * MIN)).toThrow(); // a second tap doesn't pay twice
  expect(Sparks.tick(s, T0 + 60 * MIN).changed).toBe(false);
});

test('not starting in time loses, and starting late is refused', () => {
  const s = player(),
    x = place(s);
  expect(() => Sparks.start(s, x, T0 + 5 * MIN)).toThrow();
  expect(Sparks.tick(s, T0 + 5 * MIN - 1).settled).toEqual([]);
  expect(Sparks.tick(s, T0 + 60 * MIN).settled).toEqual([x]); // the app was closed meanwhile
  expect([x.status, x.reason, x.resolvedAt]).toEqual(['lost', 'late', T0 + 5 * MIN]);
  expect(s.user.coins).toBe(1200 - x.bet.stake);
});

test('a spark that was already running under the old rules is won', () => {
  const s = player(),
    x = place(s);
  Object.assign(x, { startedAt: T0 + MIN, blockMin: 25 });
  Sparks.tick(s, T0 + 30 * MIN);
  expect(x.status).toBe('won');
});

test('any countdown from 10 seconds to 60 minutes', () => {
  const s = player();
  for (const windowMin of [0, 9 / 60, 3601 / 60, null, NaN]) expect(() => place(s, T0, { windowMin })).toThrow();
  const x = place(s, T0, { windowMin: Sparks.fromDigits('15') });
  expect(Sparks.endOf(x)).toBe(T0 + 15000);
  expect(Sparks.validWindow(60)).toBe(true);
});

test.each([
  ['15', 15, '15'],
  ['130', 90, '130'],
  ['90', 90, '130'], // like a timer: 90 seconds
  ['300', 180, '300'],
  ['6000', 3600, '6000'],
  ['', 0, '0'],
])('keypad digits "%s" are %i seconds', (typed, sec, shown) => {
  expect(Sparks.seconds(Sparks.fromDigits(typed))).toBe(sec);
  expect(Sparks.toDigits(Sparks.fromDigits(typed))).toBe(shown);
});

test('spans are written to the second', () => {
  expect([15, 60, 90, 3600].map((n) => fmtSpan(n))).toEqual([
    '15 seconds',
    '1 minute',
    '1 minute 30 seconds',
    '60 minutes',
  ]);
  expect(fmtSpan(90, true)).toBe('1m 30s');
});

test('cancelling is free for a quarter of the countdown, at most a minute', () => {
  const s = player(),
    a = place(s, T0, { windowMin: 1 });
  expect(() => Sparks.cancel(s, a, T0 + 15000)).toThrow();
  Sparks.cancel(s, a, T0 + 14000);
  expect([a.status, Stakes.balance(s)]).toEqual(['cancelled', 1200]);
  const b = place(s, T0, { windowMin: 30 });
  expect(Sparks.canCancel(b, T0 + MIN - 1)).toBe(true);
  expect(Sparks.canCancel(b, T0 + MIN)).toBe(false);
});

test('only one spark at a time', () => {
  const s = player();
  place(s);
  expect(() => place(s, T0 + 1)).toThrow();
});

test('after a loss a second try pays more, once and for half an hour', () => {
  const s = player(),
    a = place(s);
  expect(Sparks.comeback(s, T0)).toBe(null);
  Sparks.tick(s, T0 + 5 * MIN);
  expect(Sparks.comeback(s, T0 + 6 * MIN)).toBe(a);
  expect(Sparks.comeback(s, T0 + 36 * MIN)).toBe(null);
  const b = place(s, T0 + 6 * MIN, { comeback: true });
  expect(b.bet.win).toBe(Sparks.offer(s, 5).bet.win * Stakes.COMEBACK);
  Sparks.tick(s, T0 + 11 * MIN);
  expect(b.status).toBe('lost');
  expect(Sparks.comeback(s, T0 + 12 * MIN)).toBe(null);
  expect(place(s, T0 + 12 * MIN, { comeback: true }).comeback).toBe(false); // can't be claimed without a loss
});

test('sparks won on a bet are counted there', () => {
  const s = player();
  win(s, T0, { taskId: 'a' });
  win(s, T0 + MIN, { taskId: 'b' });
  expect(Sparks.doneFor(s, 'a')).toBe(1);
});

test.each([
  ['write the intro', 'Write the intro', null],
  ["I'll start writing the intro within 5 minutes", 'Write the intro', 5],
  ['in 3 min clean the desk', 'Clean the desk', 3],
  ['clean the desk within the next 10m', 'Clean the desk', 10],
  ['start the dishwasher', 'Start the dishwasher', null],
  ['read a page in 30 seconds', 'Read a page', 0.5],
  ['read a page within 1 min 30 sec', 'Read a page', 1.5],
  ['read a page within a minute', 'Read a page', 1],
  ['read a page in 1.5 min', 'Read a page', 1.5],
  ['log in', 'Log in', null],
  ['read for 25 minutes', 'Read for 25 minutes', null],
  ['read 10 pages in 2 hours', 'Read 10 pages', 120],
  ['within 5 minutes', '', 5],
])('reads "%s"', (text, title, min) => {
  expect(parseStart(text)).toEqual({ title, min });
});
