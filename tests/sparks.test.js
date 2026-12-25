/* Sparks: a short bet on starting. */
import { expect, test } from 'vitest';
import * as Model from '../src/logic/model.js';
import * as Sparks from '../src/logic/sparks.js';
import * as Stakes from '../src/logic/stakes.js';
import * as Tasks from '../src/logic/tasks.js';

const MIN = 60000;
const T0 = new Date(2026, 11, 22, 10, 0).getTime();
const spec = { title: 'Write the intro', windowMin: 5, blockMin: 15 };
const place = (s, now = T0, more) => Sparks.create(s, { ...spec, ...more }, now);
const win = (s, now, more) => {
  const x = place(s, now, more);
  Sparks.start(s, x, now + MIN);
  Sparks.tick(s, now + (1 + x.blockMin) * MIN);
  return x;
};

test('odds start at 80% and follow my record for the same window and length', () => {
  const s = Model.fresh();
  expect(Sparks.offer(s, 5, 15).p).toBeCloseTo(0.8);
  win(s, T0);
  expect(Sparks.offer(s, 5, 15).p).toBeCloseTo(5 / 6);
  expect(Sparks.offer(s, 2, 15).p).toBeCloseTo(0.8);
});

test('stakes are half of a normal bet', () => {
  const s = Model.fresh(),
    b = Sparks.offer(s, 5, 15);
  expect(b.k).toBeCloseTo(Stakes.kFor(s) / 2);
  expect(b.win).toBeCloseTo(b.k * 0.2);
  expect(b.lose).toBeCloseTo(b.k * 0.8);
});

test('starting in time and reaching the end wins, by itself', () => {
  const s = Model.fresh(),
    x = place(s);
  Sparks.start(s, x, T0 + 4 * MIN);
  expect(Sparks.tick(s, T0 + 18 * MIN).settled).toEqual([]);
  const { settled, changed } = Sparks.tick(s, T0 + 60 * MIN); // the app was closed meanwhile
  expect(changed).toBe(true);
  expect(settled).toEqual([x]);
  expect(x.status).toBe('won');
  expect(x.resolvedAt).toBe(T0 + 19 * MIN);
  expect(s.user.elo).toBeCloseTo(1200 + x.bet.win);
  expect(x.eloDelta).toBeCloseTo(x.bet.win);
  expect(s.user.skill).toBeCloseTo(1200 + x.bet.k * (1 - x.bet.p));
  expect(s.user.games).toBeCloseTo(0.5);
});

test('not starting in time loses, and starting late is refused', () => {
  const s = Model.fresh(),
    x = place(s);
  expect(() => Sparks.start(s, x, T0 + 5 * MIN)).toThrow();
  Sparks.tick(s, T0 + 5 * MIN);
  expect([x.status, x.reason]).toEqual(['lost', 'late']);
  expect(s.user.elo).toBeCloseTo(1200 - x.bet.lose);
});

test('stopping early loses; stopping after the end does not', () => {
  const s = Model.fresh(),
    a = place(s);
  Sparks.start(s, a, T0);
  Sparks.stop(s, a, T0 + 3 * MIN);
  expect([a.status, a.reason]).toEqual(['lost', 'stopped']);
  const b = place(s, T0 + 10 * MIN);
  Sparks.start(s, b, T0 + 10 * MIN);
  Sparks.stop(s, b, T0 + 25 * MIN);
  expect(b.status).toBe('won');
});

test('cancelling is free for a minute, and only before Start', () => {
  const s = Model.fresh(),
    a = place(s);
  Sparks.cancel(s, a, T0 + 30000);
  expect([a.status, s.user.elo]).toEqual(['cancelled', 1200]);
  const b = place(s);
  expect(() => Sparks.cancel(s, b, T0 + MIN)).toThrow();
  Sparks.start(s, b, T0 + 10);
  expect(() => Sparks.cancel(s, b, T0 + 20)).toThrow();
});

test('only one spark at a time', () => {
  const s = Model.fresh();
  place(s);
  expect(() => place(s, T0 + 1)).toThrow();
});

test('after a loss a smaller spark pays more, once and for half an hour', () => {
  const s = Model.fresh(),
    a = place(s);
  expect(Sparks.comeback(s, T0)).toBe(null);
  Sparks.tick(s, T0 + 5 * MIN);
  expect(Sparks.comeback(s, T0 + 6 * MIN)).toBe(a);
  expect(Sparks.comeback(s, T0 + 36 * MIN)).toBe(null);
  const b = place(s, T0 + 6 * MIN, { blockMin: 5, comeback: true });
  expect(b.bet.win).toBeCloseTo(b.bet.k * (1 - b.bet.p) * Stakes.COMEBACK);
  Sparks.tick(s, T0 + 11 * MIN);
  expect(b.status).toBe('lost');
  expect(Sparks.comeback(s, T0 + 12 * MIN)).toBe(null);
  expect(place(s, T0 + 12 * MIN, { comeback: true }).comeback).toBe(false); // can't be claimed without a loss
});

test('a spark on a bet adds its minutes to that bet once', () => {
  const s = Model.fresh();
  const bet = { p: 0.5, k: 40, win: 20, lose: 20, weight: 1 };
  const t = Tasks.create(s, { title: 'Report', path: [], deadline: T0 + 600 * MIN, bet }, T0);
  win(s, T0, { taskId: t.id });
  expect(t.timer.spentMs).toBe(15 * MIN);
  t.timer.since = T0 + 20 * MIN; // the timer runs as well: don't count twice
  win(s, T0 + 20 * MIN, { taskId: t.id });
  expect(t.timer.since).toBe(T0 + 20 * MIN);
  expect(t.timer.spentMs).toBe(15 * MIN);
  expect(Sparks.doneFor(s, t.id)).toBe(2);
});

test('a chain counts minutes of sparks won close together', () => {
  const s = Model.fresh();
  win(s, T0);
  const b = win(s, T0 + 20 * MIN);
  expect(Sparks.chainMin(s, b.resolvedAt)).toBe(30);
  expect(Sparks.chainMin(s, b.resolvedAt + 60 * MIN)).toBe(0);
});
