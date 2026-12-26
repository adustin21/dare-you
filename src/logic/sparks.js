/*
 * Sparks: "I'll start X within N minutes." A bet on starting, not on finishing.
 * Won the moment you start, however long you go on; lost when the countdown runs out.
 */
import * as Elo from './elo.js';
import * as Model from './model.js';
import * as Stakes from './stakes.js';

const MIN = 60000;
const MIN_SEC = 10,
  MAX_SEC = 3600; // longer than this is a normal bet
export const RANGE = '10 seconds to 60 minutes';
const COMEBACK_MS = 30 * MIN;

const settled = (x) => x.status === 'won' || x.status === 'lost';
export const byId = (state, id) => state.sparks.find((x) => x.id === id) || null;
export const current = (state) => state.sparks.find((x) => x.status === 'open') || null;
export const last = (state) => state.sparks.filter(settled).at(-1) || null;

/** windowMin can be a part of a minute: 0.25 is 15 seconds. */
export const seconds = (min) => Math.round(min * 60);
export const validWindow = (min) => seconds(min) >= MIN_SEC && seconds(min) <= MAX_SEC;
export const endOf = (x) => x.createdAt + seconds(x.windowMin) * 1000;

/** A time typed like on a timer: the digits fill minutes and seconds from the right, so "130" is 1m 30s and "90" is 90 seconds. */
export const fromDigits = (digits) => (Math.floor(+digits / 100) * 60 + (+digits % 100)) / 60;
export const toDigits = (min) => {
  const s = seconds(min);
  return String(Math.floor(s / 60) * 100 + (s % 60));
};

/**
 * Odds from your own record with countdowns up to twice as long or short; 80% before there is one.
 * Returns { p, range, bet }: the stakes to choose from (Stakes.limits), and the bet at the chosen or suggested one.
 */
export function offer(state, windowMin, { comeback, stake } = {}) {
  const near = (x) => Math.max(x.windowMin, windowMin) <= 2 * Math.min(x.windowMin, windowMin);
  const same = state.sparks.filter((x) => settled(x) && near(x));
  const p = (same.filter((x) => x.status === 'won').length + 4) / (same.length + 5);
  const range = Stakes.limits(state, p, { half: true });
  if (!range) return { p, range };
  const bet = {
    p,
    k: Stakes.kFor(state) * Stakes.SPARK,
    weight: Stakes.SPARK,
    ...Stakes.price(state, p, Stakes.pick(range, stake), range.house),
  };
  if (comeback) bet.win *= Stakes.COMEBACK;
  return { p, range, bet };
}

/** The lost spark that a second try can make up for, or null. */
export function comeback(state, now) {
  const x = last(state);
  return x && x.status === 'lost' && !x.comeback && !current(state) && now - x.resolvedAt < COMEBACK_MS ? x : null;
}

/** spec: { title, windowMin, taskId?, comeback?, stake? }. The countdown runs from now. */
export function create(state, spec, now) {
  if (current(state)) throw new Error('Finish the spark you have first');
  const title = String(spec.title || '').trim();
  if (!title) throw new Error('What will you start?');
  if (!validWindow(spec.windowMin)) throw new Error(`Pick ${RANGE}`);
  const extra = !!spec.comeback && !!comeback(state, now);
  const { bet } = offer(state, spec.windowMin, { comeback: extra, stake: spec.stake });
  if (!bet) throw new Error('Not enough coins. Finish an open bet first');
  const x = {
    id: Model.uid(),
    title,
    taskId: spec.taskId || null,
    windowMin: spec.windowMin,
    comeback: extra,
    createdAt: now,
    startedAt: null,
    status: 'open',
    bet,
  };
  state.sparks.push(x);
  return x;
}

/** Cancelling is free for the first quarter of the countdown, at most a minute. */
export const freeUntil = (x) => x.createdAt + Math.min(MIN, (x.windowMin * MIN) / 4);
export const canCancel = (x, now) => x.status === 'open' && now < freeUntil(x);
export function cancel(state, x, now) {
  if (!canCancel(x, now)) throw new Error('Too late to cancel this spark');
  x.status = 'cancelled';
}

function settle(state, x, won, now) {
  x.status = won ? 'won' : 'lost';
  x.reason = won ? 'done' : 'late';
  x.resolvedAt = now;
  x.surprise = won ? Stakes.surprise(state, x.bet.p) : 1;
  x.delta = Stakes.adjust(state, won ? x.bet.win * x.surprise : -x.bet.stake, now);
  Stakes.countStreak(state, won, x.bet.weight);
  Elo.learn(state, x.bet, won ? 1 : 0);
}

/** "I started": that wins it. */
export function start(state, x, now) {
  if (x.status !== 'open') throw new Error('This spark is already settled');
  if (now >= endOf(x)) throw new Error('Too late to start this one');
  x.startedAt = now;
  settle(state, x, true, now);
}

/** Settle the spark whose time is over, also when the app was closed at that moment. */
export function tick(state, now) {
  const x = current(state);
  if (!x || endOf(x) > now) return { settled: [], changed: false };
  settle(state, x, !!x.startedAt, endOf(x)); // startedAt: started before starting was enough to win
  return { settled: [x], changed: true };
}

/** Sparks won on a bet. */
export const doneFor = (state, taskId) => state.sparks.filter((x) => x.taskId === taskId && x.status === 'won').length;
