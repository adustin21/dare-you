/*
 * Sparks: "I'll start X within N minutes and keep at it for M." A bet on starting, not on finishing.
 * open and not started -> lost when the window closes; started -> won when the time is over.
 */
import * as Elo from './elo.js';
import * as Model from './model.js';
import * as Stakes from './stakes.js';

const MIN = 60000;
export const WINDOWS = [2, 5, 10];
export const BLOCKS = [10, 15, 25];
export const SMALL = 5; // minutes of the spark offered after a loss
export const BREAK_AFTER = 90; // minutes of sparks in a row
const FREE_MS = MIN;
const COMEBACK_MS = 30 * MIN;
const CHAIN_MS = 30 * MIN; // a longer pause starts a new chain

const settled = (x) => x.status === 'won' || x.status === 'lost';
export const byId = (state, id) => state.sparks.find((x) => x.id === id) || null;
export const current = (state) => state.sparks.find((x) => x.status === 'open') || null;
export const last = (state) => state.sparks.filter(settled).at(-1) || null;

/** When something happens by itself: the window closes, or the time is over. */
export const endOf = (x) => (x.startedAt ? x.startedAt + x.blockMin * MIN : x.createdAt + x.windowMin * MIN);

/** Odds from your own record with this window and length; 80% before there is one. */
export function offer(state, windowMin, blockMin, comeback) {
  const same = state.sparks.filter((x) => settled(x) && x.windowMin === windowMin && x.blockMin === blockMin);
  const p = (same.filter((x) => x.status === 'won').length + 4) / (same.length + 5);
  const bet = { p, weight: Stakes.SPARK, ...Stakes.offer(Stakes.kFor(state) * Stakes.SPARK, p) };
  if (comeback) bet.win *= Stakes.COMEBACK;
  return bet;
}

/** The lost spark that a smaller one can make up for, or null. */
export function comeback(state, now) {
  const x = last(state);
  return x && x.status === 'lost' && !x.comeback && !current(state) && now - x.resolvedAt < COMEBACK_MS ? x : null;
}

/** spec: { title, windowMin, blockMin, taskId?, comeback? } */
export function create(state, spec, now) {
  if (current(state)) throw new Error('Finish the spark you have first');
  const title = String(spec.title || '').trim();
  if (!title) throw new Error('What will you start?');
  const extra = !!spec.comeback && !!comeback(state, now);
  const x = {
    id: Model.uid(),
    title,
    taskId: spec.taskId || null,
    windowMin: spec.windowMin,
    blockMin: spec.blockMin,
    comeback: extra,
    createdAt: now,
    startedAt: null,
    status: 'open',
    bet: offer(state, spec.windowMin, spec.blockMin, extra),
  };
  state.sparks.push(x);
  return x;
}

export function start(state, x, now) {
  if (x.status !== 'open' || x.startedAt) throw new Error('This spark has already started');
  if (now >= endOf(x)) throw new Error('Too late to start this one');
  x.startedAt = now;
  const t = task(state, x);
  x.spentBefore = t ? Elo.spentMin(t, now) : 0;
}

export const canCancel = (x, now) => x.status === 'open' && !x.startedAt && now - x.createdAt < FREE_MS;
export function cancel(state, x, now) {
  if (!canCancel(x, now)) throw new Error('Too late to cancel this spark');
  x.status = 'cancelled';
}

const task = (state, x) => state.tasks.find((t) => t.id === x.taskId && t.status === 'open') || null;

/** The minutes count on the bet it belongs to, unless its own timer already counted them. */
function addTime(state, x, now) {
  const t = task(state, x);
  if (!t || !x.startedAt || t.timer.since) return;
  t.timer.spentMs = Math.max(t.timer.spentMs, x.spentBefore * MIN + (now - x.startedAt));
}

function settle(state, x, won, now, reason) {
  addTime(state, x, now);
  x.status = won ? 'won' : 'lost';
  x.reason = reason;
  x.resolvedAt = now;
  x.eloDelta = Stakes.adjust(state, won ? x.bet.win : -x.bet.lose, now);
  Elo.learn(state, x.bet, won ? 1 : 0);
}

/** "I stopped". */
export function stop(state, x, now) {
  if (x.status !== 'open' || !x.startedAt) throw new Error('This spark is not running');
  if (now >= endOf(x)) settle(state, x, true, endOf(x), 'done');
  else settle(state, x, false, now, 'stopped');
}

/** Settle the spark whose time is over, also when the app was closed at that moment. */
export function tick(state, now) {
  const x = current(state);
  if (!x || endOf(x) > now) return { settled: [], changed: false };
  settle(state, x, !!x.startedAt, endOf(x), x.startedAt ? 'done' : 'late');
  return { settled: [x], changed: true };
}

/** Sparks won on a bet. */
export const doneFor = (state, taskId) => state.sparks.filter((x) => x.taskId === taskId && x.status === 'won').length;

/** Minutes of sparks won in a row without a long pause, up to now. */
export function chainMin(state, now) {
  let sum = 0,
    from = now;
  for (const x of state.sparks.filter((s) => s.status === 'won').reverse()) {
    if (from - x.resolvedAt > CHAIN_MS) break;
    sum += x.blockMin;
    from = x.startedAt;
  }
  return sum;
}
