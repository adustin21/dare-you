/*
 * Elo math: my odds on a task, and settling it.
 * user.skill is hidden, plain Elo, and the only thing about you that sets the odds. Coins (stakes.js) never do.
 */
import * as Stakes from './stakes.js';
import * as Tree from './tree.js';

const MIN = 60000;
export const PARALLEL_WEIGHT = 0.5; // overlapping bets share attention, not purely sequential
const STUCK = 75; // difficulty added each time you replan without having moved forward
const PROGRESS = 200; // difficulty removed as reported progress goes from 0 to 1
const BONUS = 0.25,
  BONUS_WITHIN = 0.25;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export const prob = (rUser, rTask) => 1 / (1 + Math.pow(10, (rTask - rUser) / 400));
/** 0 at half the window, +200 at the full window (~24% for an even match), saturating at +500. */
export const tightAdj = (tightness) => clamp(200 * Math.log2(Math.max(tightness, 1e-6) / 0.5), -200, 500);

export function spentMin(task, now) {
  if (!task.timer) return 0;
  return (task.timer.spentMs + (task.timer.since ? now - task.timer.since : 0)) / MIN;
}

/** Minutes tracked over all attempts. */
export const total = (t, now) => (t.carriedMin || 0) + spentMin(t, now);

const paced = ({ base }) => !!base && base.progress > 0 && base.min >= 5;
/** Only the category's usual time to go by. It may be about much bigger tasks, so it never makes a deadline look tight. */
const guessed = (t) => !t.estimateMin && !paced(t);
const GUESS_MAX = 0.5; // share of the time you have that a guess may fill: where time pressure is 0

/** Minutes of work left, or null when neither you nor the category's history can say. */
export function workLeft(state, t, now, sh) {
  sh = sh || Tree.shrunk(state.tree, t.path || []);
  const base = t.base || { progress: 0, min: 0 };
  let all = t.estimateMin ? t.estimateMin * sh.overrun : sh.medianMin;
  if (paced(t)) {
    // you've shown your real pace on this very task
    const pace = base.min / base.progress;
    all = all == null ? pace : (all + pace) / 2;
  }
  if (all == null) return null;
  const left = Math.max(0, all * (1 - base.progress) - (t.spentMin || 0) * (t.estimateMin ? sh.overrun : 1));
  return guessed(t) && t.end ? Math.min(left, Math.max(0, (t.end - now) / MIN) * GUESS_MAX) : left;
}

/**
 * t: { title, path, estimateMin|null, end(ms), spentMin?, base?, stuck? }
 * others: competing open bets / batch drafts in the same shape (coveredMin: work already counted through steps).
 * weight: share of a whole bet (steps carry less than 1). Stakes.price adds the coins.
 */
export function computeBet(state, t, now, others, weight) {
  const sh = Tree.shrunk(state.tree, t.path || []);
  const raw = Math.max(1, (t.end - now) / MIN);
  let load = 0;
  const competing = [];
  for (const o of others || []) {
    if (!o.end || o.end > t.end || o.end <= now) continue;
    const rem = (workLeft(state, o, now) || 0) - (o.coveredMin || 0);
    if (rem <= 0) continue;
    load += rem * PARALLEL_WEIGHT;
    competing.push(o.title);
  }
  const available = Math.max(raw - load, raw * 0.1);
  const left = workLeft(state, t, now, sh);
  const most = guessed(t) ? available * GUESS_MAX : Infinity;
  const need = left == null ? null : Math.min(most, Math.max(1, left));
  const tightness = need == null ? null : need / available;
  const adj = need == null ? 0 : tightAdj(tightness);
  const progress = t.base ? t.base.progress : 0;
  const past = STUCK * (t.stuck || 0) - PROGRESS * progress;
  const rTask = sh.rating + adj + past;
  const rUser = state.user.skill;
  const p = prob(rUser, rTask);
  const w = weight == null ? 1 : weight;
  return {
    p,
    k: Stakes.kFor(state) * w,
    rTask,
    rUser,
    weight: w,
    basis: {
      nodePath: sh.nodePath,
      n: sh.n,
      winRate: sh.winRate,
      rating: sh.rating,
      overrun: sh.overrun,
      need,
      usual: !t.estimateMin,
      capped: need != null && need >= most, // the guess didn't fit, so time is left out of it
      tightness,
      available,
      raw,
      load,
      competing,
      adj,
      past,
      progress,
      stuck: t.stuck || 0,
    },
  };
}

export function verdict(p) {
  const pct = Math.round(p * 100);
  if (p < 0.5) return `I give you ${pct}%. I'm betting against you.`;
  if (p < 0.65) return `${pct}%. Coin flip, I'm watching.`;
  return `${pct}%. Fine, I'd back you.`;
}

/** The hidden side of a settled bet: only this moves the odds. */
export function learn(state, { p, k, weight }, S) {
  state.user.skill += k * (S - p);
  state.user.games += weight == null ? 1 : weight;
}

/** Did the tracked time land close to the estimate? Self-reported times don't count. */
export function goodPlan(task, now) {
  const tracked = (task.carriedMin || 0) + spentMin(task, now);
  return !!task.estimateMin && tracked >= 1 && Math.abs(tracked / task.estimateMin - 1) <= BONUS_WITHIN;
}

/** S: 1 win, 0 loss. actualMin: total over all attempts, or null. Returns the change in coins: the stake was already locked. */
export function resolve(state, task, S, actualMin, now, reason) {
  const { p, k, win, weight } = task.bet;
  const bonus = S === 1 && goodPlan(task, now);
  const winnings = bonus ? Math.round(win * (1 + BONUS)) : win,
    times = S ? Stakes.surprise(state, p) : 1;
  const delta = Stakes.adjust(state, S ? winnings * times : -Stakes.lossOf(state, task, now), now);
  Stakes.countStreak(state, S === 1, weight);
  learn(state, task.bet, S);

  let ratio = null;
  if (actualMin != null && task.estimateMin) {
    ratio = actualMin / task.estimateMin;
    if (!S && ratio < 1) ratio = null; // an unfinished task only tells us something if it already overran
  }
  Tree.record(state.tree, task.path, S, (k / 2) * (S - p), ratio, actualMin);

  if (task.timer) {
    task.timer.spentMs = spentMin(task, now) * MIN;
    task.timer.since = null;
  }
  task.status = S ? 'won' : 'lost';
  task.resolvedAt = now;
  task.actualMin = actualMin;
  task.delta = delta - (task.paid || 0); // what the whole bet cost or earned, extensions included
  task.bonus = bonus;
  task.surprise = times;
  task.reason = reason || (S ? 'done' : 'gave up');
  return delta;
}
