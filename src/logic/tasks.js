/*
 * Bets as a tree: steps (parentId) and attempts (prevId), plus extending and splitting.
 * weight: how much of a whole bet it is. 1 for a task; steps share a pool taken from their parent, and lock coins to match.
 * base:   { progress 0..1, min } how far the work was, and the minutes tracked, when the current odds were set.
 */
import * as Model from './model.js';
import * as Tree from './tree.js';
import * as Elo from './elo.js';
import * as Session from './session.js';
import * as Stakes from './stakes.js';

const LIVE_POOL = 0.5; // steps of a live bet share an extra half stake
/** What a bet with steps locks in all, as a multiple of its stake. */
export const WITH_STEPS = 1 + LIVE_POOL;
const PLAN_POOL = 1; // the parent already lost: its steps carry the whole stake
const EXTEND_PRICE = 0.5; // share of the stake that is lost for moving a deadline before it passes; the rest stays on the bet

export const NO_COINS = 'Not enough coins. Finish an open bet first.';
const { FREE_MS } = Stakes;
export const LONG_MIN = 120; // longer than this is better done in steps
const HABIT_DAYS = 2, // the same bet on this many earlier days makes it a habit
  HABIT_WITHIN = 30 * 86400000;

export const byId = (state, id) => state.tasks.find((t) => t.id === id) || null;
export const next = (state, t) => state.tasks.find((x) => x.prevId === t.id && x.status !== 'cancelled') || null;
export const isDue = (state, t, now) => {
  const end = Session.taskEnd(state, t);
  return t.status === 'open' && end != null && end <= now;
};

/** You keep betting on this: it came up on other days before. Attempts and steps don't count. */
export function isHabit(state, title, now) {
  const key = Tree.norm(title),
    day = (t) => new Date(t).toDateString();
  const days = state.tasks
    .filter((t) => !t.prevId && !t.parentId && t.status !== 'cancelled' && now - t.createdAt < HABIT_WITHIN)
    .filter((t) => Tree.norm(t.title) === key)
    .map((t) => day(t.createdAt));
  return new Set(days.filter((d) => d !== day(now))).size >= HABIT_DAYS;
}

/** Current steps: cancelled ones and attempts that were replaced don't count. */
export const steps = (state, id) =>
  state.tasks.filter((t) => t.parentId === id && t.status !== 'cancelled' && !next(state, t));

export function progress(state, t) {
  const s = steps(state, t.id);
  return {
    done: s.filter((x) => x.status === 'won').length,
    total: s.length,
    open: s.filter((x) => x.status === 'open').length,
  };
}

/** All attempts at the same task, oldest first. */
export function attempts(state, t) {
  const out = [t];
  for (let p = byId(state, t.prevId); p; p = byId(state, p.prevId)) out.unshift(p);
  for (let n = next(state, t); n; n = next(state, n)) out.push(n);
  return out;
}

/** The task, its ancestors and its descendants: the same work, so they never compete for time. */
export function kin(state, id) {
  const out = new Set();
  for (let t = byId(state, id); t && !out.has(t.id); t = byId(state, t.parentId)) out.add(t.id);
  (function down(pid) {
    for (const t of state.tasks)
      if (t.parentId === pid && !out.has(t.id)) {
        out.add(t.id);
        down(t.id);
      }
  })(id);
  return out;
}

const shape = (state, t, now) => ({
  title: t.title,
  path: t.path,
  estimateMin: t.estimateMin,
  end: Session.taskEnd(state, t),
  base: t.base,
  stuck: t.stuck,
  spentMin: Math.max(0, Elo.total(t, now) - (t.base ? t.base.min : 0)),
});

/** Open bets as competitors for time. A parent only counts for the work its steps don't cover. */
export function others(state, now, skip) {
  return state.tasks
    .filter((t) => t.status === 'open' && !(skip && skip.has(t.id)))
    .map((t) => {
      const o = shape(state, t, now);
      o.coveredMin = steps(state, t.id)
        .filter((s) => s.status === 'open')
        .reduce((sum, s) => sum + (Elo.workLeft(state, shape(state, s, now), now) || 0), 0);
      return o;
    });
}

/** spec: { raw?, title, path, estimateMin, deadline, sessionId, bet, ... } */
export function create(state, spec, now) {
  const t = Object.assign(
    {
      id: Model.uid(),
      raw: spec.title,
      estimateMin: null,
      deadline: null,
      sessionId: null,
      parentId: null,
      prevId: null,
      carriedMin: 0,
      base: null,
      stuck: 0,
      paid: 0,
      extensions: [],
      learned: [],
      createdAt: now,
      status: 'open',
      timer: { spentMs: 0, since: null },
    },
    spec,
  );
  state.tasks.push(t);
  return t;
}

// ---------- extend / new attempt ----------
/** Odds for the work that is left. progress: 0..1 as reported by the user. */
function replanInput(t, prog, end, now) {
  const before = t.base ? t.base.progress : 0;
  return {
    title: t.title,
    path: t.path,
    estimateMin: t.estimateMin,
    end,
    base: { progress: prog, min: Elo.total(t, now) },
    stuck: prog > before ? 0 : (t.stuck || 0) + 1,
  };
}

const isStep = (state, t) => !!byId(state, t.parentId);

/** Coins of a new attempt. A step keeps its share; for a task you choose. Null when there aren't enough. */
function retryCoins(state, t, p, chosen, now) {
  if (!isStep(state, t)) {
    const range = Stakes.limits(state, p, {
      losing: t.status === 'open' ? t : null,
      habit: isHabit(state, t.title, now),
    });
    return range && { range, size: Stakes.pick(range, chosen), house: range.house };
  }
  const { size, stake } = t.bet;
  return !stake || stake <= Stakes.room(state) ? { range: null, size, house: !stake } : null;
}

/**
 * New odds and coins. extending: the bet goes on with what is left of its stake; otherwise it is a new attempt.
 * Returns { p, range, bet }. range: the stakes to choose from, if you can. bet: missing without coins for it.
 */
export function replanBet(state, t, prog, end, now, { extending, stake } = {}) {
  const input = replanInput(t, prog, end, now);
  const odds = Elo.computeBet(state, input, now, others(state, now, kin(state, t.id)), t.bet.weight);
  const coins = extending
    ? { range: null, size: t.bet.size * (1 - EXTEND_PRICE), house: !t.bet.stake }
    : retryCoins(state, t, odds.p, stake, now);
  if (!coins) return { p: odds.p, range: null };
  return { p: odds.p, range: coins.range, bet: { ...odds, ...Stakes.price(state, odds.p, coins.size, coins.house) } };
}

export const extendCost = (t) => t.bet.stake * EXTEND_PRICE;

/** Before the deadline: lose part of the stake, keep the rest on the bet, get new odds. */
export function extend(state, t, prog, end, now) {
  const old = Session.taskEnd(state, t);
  if (t.status !== 'open' || old <= now) throw new Error('The deadline has already passed');
  if (end <= old) throw new Error('Pick a later deadline');
  const { bet } = replanBet(state, t, prog, end, now, { extending: true }),
    input = replanInput(t, prog, end, now);
  const paid = -Stakes.adjust(state, -extendCost(t), now);
  t.paid = (t.paid || 0) + paid;
  (t.extensions = t.extensions || []).push({ at: now, from: old, to: end, paid });
  Object.assign(t, { deadline: end, sessionId: null, bet, base: input.base, stuck: input.stuck });
  return paid;
}

/** Why there can't be a new attempt at t now, or ''. */
export function retryProblem(state, t) {
  const counted = [...kin(state, t.id)].some((id) => byId(state, id).status === 'open'); // as one of the open bets
  return counted || Stakes.freeSlots(state) > 0 ? '' : `${Stakes.MAX_OPEN} open bets is the limit. Finish one first.`;
}

/**
 * After a loss: a new linked bet on the same task. Its steps move along.
 * offered: the bet that was shown before the loss, which has changed the odds since.
 */
export function retry(state, t, prog, end, now, { sessionId, stake, offered } = {}) {
  if (t.status !== 'lost' || next(state, t)) throw new Error('This task already has a newer attempt');
  if (end <= now) throw new Error('Pick a deadline in the future');
  const problem = retryProblem(state, t);
  if (problem) throw new Error(problem);
  const bet = offered || replanBet(state, t, prog, end, now, { stake }).bet,
    input = replanInput(t, prog, end, now);
  if (!bet) throw new Error(NO_COINS);
  const n = create(
    state,
    {
      raw: t.raw,
      title: t.title,
      path: t.path,
      estimateMin: t.estimateMin,
      deadline: sessionId ? null : end,
      sessionId: sessionId || null,
      parentId: t.parentId || null,
      prevId: t.id,
      carriedMin: Elo.total(t, now),
      base: input.base,
      stuck: input.stuck,
      bet,
    },
    now,
  );
  for (const s of state.tasks) if (s.parentId === t.id) s.parentId = n.id;
  return n;
}

// ---------- steps ----------
const firstSteps = (state, parent) =>
  parent.id ? state.tasks.filter((t) => t.parentId === parent.id && !t.prevId && t.status !== 'cancelled') : [];

/** Fresh bets can be taken back for free. */
export const isFree = (state, t, now) =>
  t.status === 'open' && now - t.createdAt < FREE_MS && !t.paid && !steps(state, t.id).length;
/** Once work has started the estimate is part of the bet, or you could match it to the timer afterwards. */
export const timeLocked = (t, now) =>
  t.status !== 'open' || now - t.createdAt >= FREE_MS || Elo.total(t, now) > 0 || !!t.base;

function scale(t, weight) {
  const { bet } = t,
    f = bet.weight ? weight / bet.weight : 0;
  return { ...bet, weight, k: bet.k * f, size: bet.size * f, stake: bet.stake * f, win: bet.win * f };
}

/** Share the parent's step pool among its open steps again. add: steps about to be created. gone: ids being removed. */
function stepWeight(state, parent, add, live, gone, now) {
  const first = firstSteps(state, parent).filter((t) => !(gone && gone.has(t.id) && isFree(state, t, now)));
  const kept = first.filter((t) => t.status === 'open' && !(gone && gone.has(t.id)));
  const used = first.filter((t) => !kept.includes(t)).reduce((s, t) => s + t.bet.weight, 0); // settled steps used up their share
  const pool = parent.bet.weight * (live ? LIVE_POOL : PLAN_POOL);
  return { weight: Math.max(0, pool - used) / Math.max(1, kept.length + add), kept };
}

export function reweigh(state, parentId) {
  const parent = byId(state, parentId);
  if (!parent) return;
  const { weight, kept } = stepWeight(state, parent, 0, parent.status === 'open');
  for (const t of kept) t.bet = scale(t, weight);
}

/**
 * Time the steps may take together: the task's estimate, or without one the time left until `end`.
 * over: more than allowed, and worse than it already was.
 */
export function budget(state, parent, rows, now, end) {
  const sum = (list) => list.reduce((s, x) => s + (x.estimateMin || 0), 0);
  const cur = parent.id ? steps(state, parent.id) : [];
  const max = parent.estimateMin || (end ? Math.max(0, Math.floor((end - now) / 60000)) : null);
  const done = parent.estimateMin ? sum(cur.filter((s) => s.status === 'won')) : 0;
  const used = done + sum(rows),
    before = done + sum(cur.filter((s) => s.status === 'open'));
  return { max, used, done, over: max != null && used > max && used > before };
}

/**
 * What the step list would look like, without saving. rows: { id? (existing step), title, estimateMin, path?, end? }.
 * Open steps that are missing from rows are being removed. parent may be a draft: { path, estimateMin, bet: { weight: 1, size, stake } }.
 * parentEnd: deadline of a live parent (steps can't outlast it), or null when the parent is already lost.
 */
export function plan(state, parent, rows, now, parentEnd, fallbackEnd) {
  const keep = new Set(rows.map((r) => r.id).filter(Boolean));
  const open = parent.id ? steps(state, parent.id).filter((s) => s.status === 'open') : [];
  const gone = open.filter((s) => !keep.has(s.id));
  const { weight, kept } = stepWeight(
    state,
    parent,
    rows.filter((r) => !r.id).length,
    parentEnd != null,
    new Set(gone.map((s) => s.id)),
    now,
  );
  const full = rows.map((r) => {
    const task = r.id ? byId(state, r.id) : null;
    if (task)
      return {
        row: r,
        task,
        changed: (r.estimateMin || null) !== (task.estimateMin || null),
        load: Object.assign(shape(state, task, now), { estimateMin: r.estimateMin || null }),
      };
    let end = r.end || parentEnd || fallbackEnd || null;
    if (end && parentEnd) end = Math.min(end, parentEnd);
    return {
      row: r,
      task,
      changed: true,
      load: { title: r.title, path: r.path || parent.path, estimateMin: r.estimateMin || null, end },
    };
  });
  const rest = others(state, now, parent.id ? kin(state, parent.id) : null);
  // a parent of weight 0 is a step that came after the pool was used up: its own steps are worth nothing either
  const perWeight = parent.bet.weight ? parent.bet.size / parent.bet.weight : 0;
  const stepBet = (load, competing, w) => {
    const odds = Elo.computeBet(state, load, now, competing, w);
    return { ...odds, ...Stakes.price(state, odds.p, perWeight * w, !parent.bet.stake) };
  };
  return {
    gone,
    weight,
    rows: full.map((x, i) => {
      const { load, task } = x,
        w = task && !kept.includes(task) ? task.bet.weight : weight;
      const bet =
        task && !x.changed
          ? scale(task, w)
          : load.end && load.end > now
            ? stepBet(load, rest.concat(full.filter((y, j) => j !== i && y.load.end).map((y) => y.load)), w)
            : null;
      return Object.assign({}, x.row, {
        path: load.path,
        end: load.end,
        ownEnd: !!x.row.end && load.end === x.row.end,
        task,
        changed: x.changed,
        bet,
      });
    }),
  };
}

/** Coins it costs to remove these steps: nothing while they are fresh, otherwise the same as giving up. */
export const removalCost = (state, list, now) =>
  list.reduce((s, t) => s + (isFree(state, t, now) ? 0 : Stakes.lossOf(state, t, now)), 0);

/** The steps of p, a result of plan, lock more coins than there are. */
export function tooMany(state, p) {
  const sum = (list) => list.reduce((s, x) => s + (x && x.bet ? x.bet.stake : 0), 0);
  return sum(p.rows) - sum(p.rows.map((r) => r.task)) > Math.max(0, Stakes.room(state)) + 1e-6;
}

/**
 * Save an edited step list. Checks everything first, so a refused edit changes nothing.
 * offered: the plan that was shown before the parent was lost, which has changed the odds since.
 */
export function editSteps(state, parent, rows, now, fallbackEnd, offered) {
  const live = parent.status === 'open';
  const parentEnd = live ? Session.taskEnd(state, parent) : null;
  if (live && parentEnd <= now) throw new Error('Settle this bet before changing its steps');
  if (rows.some((r) => !String(r.title || '').trim())) throw new Error('Every step needs a name');
  const p = offered || plan(state, parent, rows, now, parentEnd, fallbackEnd);
  for (const r of p.rows) {
    if (!r.bet) throw new Error('Every step needs a deadline in the future');
    if (!r.task || !r.changed) continue;
    if (timeLocked(r.task, now)) throw new Error(`The time for “${r.task.title}” is fixed now`);
    const b = budget(
      state,
      Object.assign({}, r.task, { estimateMin: r.estimateMin || null }),
      steps(state, r.task.id).filter((s) => s.status === 'open'),
      now,
      r.end,
    );
    if (b.max != null && b.used > b.max) throw new Error(`The steps of “${r.task.title}” need more time than that`);
  }
  if (budget(state, parent, rows, now, parentEnd || Math.max(0, ...p.rows.map((r) => r.end))).over)
    throw new Error('The steps take longer than the whole task');
  if (tooMany(state, p)) throw new Error(NO_COINS);

  let cost = 0;
  for (const t of p.gone) {
    if (isFree(state, t, now)) t.status = 'cancelled';
    else cost -= Elo.resolve(state, t, 0, Elo.total(t, now) || null, now, 'gave up');
  }
  const added = [];
  for (const r of p.rows) {
    if (r.task) {
      Object.assign(r.task, { title: r.title.trim(), estimateMin: r.estimateMin || null, bet: r.bet });
      continue;
    }
    const path = Tree.canonical(state.tree, r.path);
    Tree.ensurePath(state.tree, path);
    const onSession = live && parent.sessionId && !r.ownEnd;
    added.push(
      create(
        state,
        {
          title: r.title.trim(),
          path,
          estimateMin: r.estimateMin || null,
          deadline: onSession ? null : r.end,
          sessionId: onSession ? parent.sessionId : null,
          parentId: parent.id,
          bet: r.bet,
        },
        now,
      ),
    );
  }
  return { added, removed: p.gone, cost };
}

/** Add steps, keeping the open ones as they are. */
export function split(state, parent, specs, now, fallbackEnd) {
  const open = steps(state, parent.id)
    .filter((s) => s.status === 'open')
    .map((s) => ({ id: s.id, title: s.title, estimateMin: s.estimateMin }));
  return editSteps(state, parent, open.concat(specs), now, fallbackEnd).added;
}
