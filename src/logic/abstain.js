/*
 * Abstain bets: "I won't do X until...". The period is cut into equal segments, and the stake is split evenly over them:
 * a slip costs that share only. segs: { start, end, status: open | clean | slip | void, delta?, at?, reason?, seen? }
 * habit: what is avoided, as a key for its own record.
 */
import * as Dates from './dates.js';
import * as Elo from './elo.js';
import * as Model from './model.js';
import * as Phrase from './phrase.js';
import * as Stakes from './stakes.js';

const MIN = 60000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;
const FREE_MS = 5 * MIN;
const ANSWER_MS = DAY;
const COMEBACK_MIN = 30;
const NO_ANSWER = 'no answer';

export const byId = (state, id) => state.abstains.find((a) => a.id === id) || null;
export const open = (state) => state.abstains.filter((a) => a.status === 'open');
export const habit = (text) =>
  Phrase.tokens(text)
    .map((x) => x.t)
    .sort()
    .join(' ') || Phrase.norm(text);

/** The end of a period that only has a start: 18:00, the end of the day, or 6:00 after an evening or in the night. */
export function usualEnd(start) {
  const h = start.getHours();
  if (h < 5) return Dates.at(start, 6, 0);
  if (h < 15) return Dates.at(start, 18, 0);
  return h < 19 ? Dates.at(start, 23, 59) : Dates.at(Dates.addDays(start, 1), 6, 0);
}

/** An hour each up to 6 hours, half a day up to 3 days, otherwise a day. Equal, so there is no short last one. */
export function segments(start, end) {
  const all = end - start;
  const n = Math.max(1, Math.round(all / (all <= 6 * HOUR ? HOUR : all <= 3 * DAY ? DAY / 2 : DAY)));
  const at = (i) => Math.round(start + (all * i) / n);
  return Array.from({ length: n }, (_, i) => ({ start: at(i), end: at(i + 1), status: 'open' }));
}

/** Slips per hour. Only what you answered counts. */
function hazard(state, key) {
  let slips = 0,
    clean = 0;
  for (const a of state.abstains) {
    if (a.habit !== key || a.comeback) continue;
    for (const s of a.segs) {
      if (s.status === 'clean') clean += (s.end - s.start) / HOUR;
      else if (s.status === 'slip' && !s.reason) slips++;
    }
  }
  return (slips + 1) / (clean + 24);
}

/** What n segments pay at odds p each. size, stake and most are for the whole bet, win and lose for one segment. */
function price(state, p, n, size, house) {
  const { stake, win } = Stakes.price(state, p, size, house);
  return { size, stake, most: win, win: win / n, lose: stake / n };
}

/**
 * spec: { habit, start, end, stake?, pledged? }. p is for one segment, pAll for the whole period.
 * Returns { pAll, range, bet }: the stakes to choose from (Stakes.limits), and the bet at the chosen or suggested one.
 */
export function offer(state, spec) {
  const n = segments(spec.start, spec.end).length;
  const p = Math.exp((-hazard(state, spec.habit) * (spec.end - spec.start)) / HOUR / n);
  const pAll = p ** n,
    range = Stakes.limits(state, pAll, { pledged: spec.pledged });
  if (!range) return { pAll, range };
  const coins = price(state, p, n, Stakes.pick(range, spec.stake), range.house);
  return { pAll, range, bet: { p, pAll, n, k: Stakes.kFor(state) / n, weight: 1 / n, ...coins } };
}

function add(state, spec, bet, segs, now) {
  const a = Object.assign({ id: Model.uid(), createdAt: now, status: 'open', comeback: false }, spec, {
    bet,
    segs,
  });
  state.abstains.push(a);
  return a;
}

/** An open bet on the same habit in the same time: it would pay twice for one effort. The small one after a slip may overlap. */
export const clash = (state, { habit: key, start, end }) =>
  open(state).find((a) => !a.comeback && a.habit === key && a.start < end && a.end > start) || null;

/** spec: { raw?, title, habit, start, end, stake? } */
export function create(state, spec, now) {
  if (spec.end <= Math.max(now, spec.start)) throw new Error('Pick a time in the future');
  if (clash(state, spec)) throw new Error('You already have a bet on this');
  const { raw, title, habit: key, start, end } = spec,
    { bet } = offer(state, spec);
  if (!bet) throw new Error('Not enough coins. Finish an open bet first');
  if (Stakes.freeSlots(state) < 1) throw new Error(`${Stakes.MAX_OPEN} open bets is the limit`);
  return add(state, { raw, title, habit: key, start, end }, bet, segments(start, end), now);
}

/** After a slip: half an hour clean, or null without coins for it. Slips come in groups, so it has its own odds: 80% until there is a record. */
export function comeback(state, a, now) {
  const tries = state.abstains.filter((x) => x.comeback && x.status !== 'open' && !x.segs.some((s) => s.reason));
  const p = (tries.filter((x) => x.status === 'won').length + 4) / (tries.length + 5);
  const range = Stakes.limits(state, p, { half: true });
  if (!range) return null;
  const bet = {
    p,
    pAll: p,
    n: 1,
    k: Stakes.kFor(state) * Stakes.SPARK,
    weight: Stakes.SPARK,
    ...price(state, p, 1, range.suggested, range.house),
  };
  bet.win *= Stakes.COMEBACK;
  bet.most = bet.win;
  const end = now + COMEBACK_MIN * MIN;
  return add(
    state,
    { title: a.title, habit: a.habit, start: now, end, comeback: true },
    bet,
    [{ start: now, end, status: 'open' }],
    now,
  );
}

// ---------- check-ins ----------
/** Segments that ended and wait for an answer, oldest first. */
export const due = (a, now) => a.segs.filter((s) => s.status === 'open' && s.end <= now);
/** The segment running now, whatever its status. */
export const running = (a, now) => a.segs.find((s) => s.start <= now && s.end > now) || null;
export const cleanCount = (a) => a.segs.filter((s) => s.status === 'clean').length;

function settle(state, a, s, clean, now, reason) {
  s.status = clean ? 'clean' : 'slip';
  s.at = now;
  if (reason) s.reason = reason;
  s.delta = Stakes.adjust(state, clean ? a.bet.win : -a.bet.lose, now);
  Elo.learn(state, a.bet, clean ? 1 : 0);
}

/** Close the bet once nothing is open. It counts as won if it earned coins. A surprise needs a period without a slip. */
function finish(state, a, now, reason) {
  if (a.segs.some((s) => s.status === 'open')) return;
  a.delta = a.segs.reduce((sum, s) => sum + (s.delta || 0), 0);
  a.surprise = cleanCount(a) === a.segs.length ? Stakes.surprise(state, a.bet.pAll) : 1;
  if (a.surprise > 1) a.delta += Stakes.adjust(state, a.delta * (a.surprise - 1), now);
  a.status = cleanCount(a) && a.delta >= 0 ? 'won' : 'lost';
  Stakes.countStreak(state, a.status === 'won', a.comeback ? Stakes.SPARK : 1);
  a.resolvedAt = now;
  if (reason) a.reason = reason;
}

/** "Still clean": the oldest waiting segment, or all of them. */
export function clean(state, a, now, all) {
  const list = due(a, now);
  if (!list.length) throw new Error('Nothing to check in yet');
  for (const s of all ? list : list.slice(0, 1)) settle(state, a, s, true, now);
  finish(state, a, now);
}

/** What "I slipped" is about: the oldest waiting segment, or else the running one. */
export const slippable = (a, now) =>
  due(a, now)[0] || a.segs.find((s) => s.status === 'open' && s.start <= now && s.end > now) || null;

export function slip(state, a, now) {
  const s = slippable(a, now);
  if (!s) throw new Error('This part is already lost');
  settle(state, a, s, false, now);
  finish(state, a, now);
  return s;
}

/** Stop the whole bet: costs the segment you are in, the rest is dropped. */
export function end(state, a, now) {
  const s = slippable(a, now) || (now < a.start ? a.segs[0] : null);
  if (s) settle(state, a, s, false, now, 'gave up');
  for (const x of a.segs) if (x.status === 'open') x.status = 'void';
  finish(state, a, now, 'gave up');
}

export const isFree = (a, now) =>
  a.status === 'open' && !a.comeback && now - a.createdAt < FREE_MS && a.segs.every((s) => s.status === 'open');
export function cancel(state, a, now) {
  if (!isFree(a, now)) throw new Error('Too late to cancel. End it or hold on.');
  a.status = 'cancelled';
}

/** Returns { due, ended, changed }: bets with a segment that just ended, and bets that closed without an answer. */
export function tick(state, now) {
  const waiting = [],
    ended = [];
  let changed = false;
  for (const a of open(state)) {
    for (const s of due(a, now)) {
      if (s.end + ANSWER_MS <= now) settle(state, a, s, false, now, NO_ANSWER);
      else if (!s.seen) {
        s.seen = true;
        if (!waiting.includes(a)) waiting.push(a);
      } else continue;
      changed = true;
    }
    finish(state, a, now);
    if (a.status !== 'open') ended.push(a);
  }
  return { due: waiting, ended, changed };
}
