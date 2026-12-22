/*
 * Bets as a tree: steps (parentId) and attempts (prevId), plus extending and splitting.
 * weight: how much of a normal stake a bet carries. 1 for a task; steps share a pool taken from their parent.
 * base:   { progress 0..1, min } how far the work was, and the minutes tracked, when the current odds were set.
 */
(function (DY) {
  const E = () => DY.elo;
  const LIVE_POOL = 0.5;    // steps of a live bet share an extra half stake
  const PLAN_POOL = 1;      // the parent already lost: its steps carry the whole stake
  const EXTEND_PRICE = 0.5; // share of the loss paid for moving a deadline before it passes

  const FREE_MS = 5 * 60000; // a bet can be taken back or re-estimated this long

  const byId = (state, id) => state.tasks.find((t) => t.id === id) || null;
  const next = (state, t) => state.tasks.find((x) => x.prevId === t.id && x.status !== 'cancelled') || null;
  const total = (t, now) => (t.carriedMin || 0) + E().spentMin(t, now);
  const isDue = (state, t, now) => { const end = DY.session.taskEnd(state, t); return t.status === 'open' && end != null && end <= now; };

  /** Current steps: cancelled ones and attempts that were replaced don't count. */
  const steps = (state, id) => state.tasks.filter((t) => t.parentId === id && t.status !== 'cancelled' && !next(state, t));

  function progress(state, t) {
    const s = steps(state, t.id);
    return { done: s.filter((x) => x.status === 'won').length, total: s.length, open: s.filter((x) => x.status === 'open').length };
  }

  /** All attempts at the same task, oldest first. */
  function attempts(state, t) {
    const out = [t];
    for (let p = byId(state, t.prevId); p; p = byId(state, p.prevId)) out.unshift(p);
    for (let n = next(state, t); n; n = next(state, n)) out.push(n);
    return out;
  }

  /** The task, its ancestors and its descendants: the same work, so they never compete for time. */
  function kin(state, id) {
    const out = new Set();
    for (let t = byId(state, id); t && !out.has(t.id); t = byId(state, t.parentId)) out.add(t.id);
    (function down(pid) { for (const t of state.tasks) if (t.parentId === pid && !out.has(t.id)) { out.add(t.id); down(t.id); } })(id);
    return out;
  }

  const shape = (state, t, now) => ({
    title: t.title, path: t.path, estimateMin: t.estimateMin, end: DY.session.taskEnd(state, t), base: t.base, stuck: t.stuck,
    spentMin: Math.max(0, total(t, now) - (t.base ? t.base.min : 0)),
  });

  /** Open bets as competitors for time. A parent only counts for the work its steps don't cover. */
  function others(state, now, skip) {
    return state.tasks.filter((t) => t.status === 'open' && !(skip && skip.has(t.id))).map((t) => {
      const o = shape(state, t, now);
      o.coveredMin = steps(state, t.id).filter((s) => s.status === 'open')
        .reduce((sum, s) => sum + (E().workLeft(state, shape(state, s, now)) || 0), 0);
      return o;
    });
  }

  /** spec: { raw?, title, path, estimateMin, deadline, sessionId, bet, ... } */
  function create(state, spec, now) {
    const t = Object.assign({
      id: DY.store.uid(), raw: spec.title, estimateMin: null, deadline: null, sessionId: null, parentId: null, prevId: null,
      carriedMin: 0, base: null, stuck: 0, paid: 0, extensions: [], learned: [],
      createdAt: now, status: 'open', timer: { spentMs: 0, since: null },
    }, spec);
    state.tasks.push(t);
    return t;
  }

  // ---------- extend / new attempt ----------
  /** Odds for the work that is left. progress: 0..1 as reported by the user. */
  function replanInput(t, prog, end, now) {
    const before = t.base ? t.base.progress : 0;
    return {
      title: t.title, path: t.path, estimateMin: t.estimateMin, end,
      base: { progress: prog, min: total(t, now) },
      stuck: prog > before ? 0 : (t.stuck || 0) + 1,
    };
  }

  function replanBet(state, t, prog, end, now) {
    return E().computeBet(state, replanInput(t, prog, end, now), now, others(state, now, kin(state, t.id)), t.bet.weight);
  }

  const extendCost = (t) => E().lossOf(t.bet) * EXTEND_PRICE;

  /** Before the deadline: pay part of the loss, keep the bet, get new odds. */
  function extend(state, t, prog, end, now) {
    const old = DY.session.taskEnd(state, t);
    if (t.status !== 'open' || old <= now) throw new Error('The deadline has already passed');
    if (end <= old) throw new Error('Pick a later deadline');
    const bet = replanBet(state, t, prog, end, now), input = replanInput(t, prog, end, now);
    const paid = -E().adjust(state, -extendCost(t), now);
    t.paid = (t.paid || 0) + paid;
    (t.extensions = t.extensions || []).push({ at: now, from: old, to: end, paid });
    Object.assign(t, { deadline: end, sessionId: null, bet, base: input.base, stuck: input.stuck });
    return paid;
  }

  /** After a loss: a new linked bet on the same task. Its steps move along. */
  function retry(state, t, prog, end, now, sessionId) {
    if (t.status !== 'lost' || next(state, t)) throw new Error('This task already has a newer attempt');
    if (end <= now) throw new Error('Pick a deadline in the future');
    const bet = replanBet(state, t, prog, end, now), input = replanInput(t, prog, end, now);
    const n = create(state, {
      raw: t.raw, title: t.title, path: t.path, estimateMin: t.estimateMin, deadline: sessionId ? null : end, sessionId: sessionId || null,
      parentId: t.parentId || null, prevId: t.id, carriedMin: total(t, now), base: input.base, stuck: input.stuck, bet,
    }, now);
    for (const s of state.tasks) if (s.parentId === t.id) s.parentId = n.id;
    return n;
  }

  // ---------- steps ----------
  const firstSteps = (state, parent) => (parent.id ? state.tasks.filter((t) => t.parentId === parent.id && !t.prevId && t.status !== 'cancelled') : []);

  /** Fresh bets can be taken back for free. */
  const isFree = (state, t, now) => t.status === 'open' && now - t.createdAt < FREE_MS && !t.paid && !steps(state, t.id).length;
  /** Once work has started the estimate is part of the bet, or you could match it to the timer afterwards. */
  const timeLocked = (t, now) => t.status !== 'open' || now - t.createdAt >= FREE_MS || total(t, now) > 0 || !!t.base;

  function scale(t, weight) {
    const f = t.bet.weight ? weight / t.bet.weight : 0;
    return Object.assign({}, t.bet, { weight, k: t.bet.k * f, win: E().winOf(t.bet) * f, lose: E().lossOf(t.bet) * f });
  }

  /** Share the parent's step pool among its open steps again. add: steps about to be created. gone: ids being removed. */
  function stepWeight(state, parent, add, live, gone, now) {
    const first = firstSteps(state, parent).filter((t) => !(gone && gone.has(t.id) && isFree(state, t, now)));
    const kept = first.filter((t) => t.status === 'open' && !(gone && gone.has(t.id)));
    const used = first.filter((t) => !kept.includes(t)).reduce((s, t) => s + t.bet.weight, 0);   // settled steps used up their share
    const pool = parent.bet.weight * (live ? LIVE_POOL : PLAN_POOL);
    return { weight: Math.max(0, pool - used) / Math.max(1, kept.length + add), kept };
  }

  function reweigh(state, parentId) {
    const parent = byId(state, parentId);
    if (!parent) return;
    const { weight, kept } = stepWeight(state, parent, 0, parent.status === 'open');
    for (const t of kept) t.bet = scale(t, weight);
  }

  /**
   * Time the steps may take together: the task's estimate, or without one the time left until `end`.
   * over: more than allowed, and worse than it already was.
   */
  function budget(state, parent, rows, now, end) {
    const sum = (list) => list.reduce((s, x) => s + (x.estimateMin || 0), 0);
    const cur = parent.id ? steps(state, parent.id) : [];
    const max = parent.estimateMin || (end ? Math.max(0, Math.floor((end - now) / 60000)) : null);
    const done = parent.estimateMin ? sum(cur.filter((s) => s.status === 'won')) : 0;
    const used = done + sum(rows), before = done + sum(cur.filter((s) => s.status === 'open'));
    return { max, used, done, over: max != null && used > max && used > before };
  }

  /**
   * What the step list would look like, without saving. rows: { id? (existing step), title, estimateMin, path?, end? }.
   * Open steps that are missing from rows are being removed. parent may be a draft: { path, estimateMin, bet: { weight: 1 } }.
   * parentEnd: deadline of a live parent (steps can't outlast it), or null when the parent is already lost.
   */
  function plan(state, parent, rows, now, parentEnd, fallbackEnd) {
    const keep = new Set(rows.map((r) => r.id).filter(Boolean));
    const open = parent.id ? steps(state, parent.id).filter((s) => s.status === 'open') : [];
    const gone = open.filter((s) => !keep.has(s.id));
    const { weight, kept } = stepWeight(state, parent, rows.filter((r) => !r.id).length, parentEnd != null, new Set(gone.map((s) => s.id)), now);
    const full = rows.map((r) => {
      const task = r.id ? byId(state, r.id) : null;
      if (task) return { row: r, task, changed: (r.estimateMin || null) !== (task.estimateMin || null), load: Object.assign(shape(state, task, now), { estimateMin: r.estimateMin || null }) };
      let end = r.end || parentEnd || fallbackEnd || null;
      if (end && parentEnd) end = Math.min(end, parentEnd);
      return { row: r, task, changed: true, load: { title: r.title, path: r.path || parent.path, estimateMin: r.estimateMin || null, end } };
    });
    const rest = others(state, now, parent.id ? kin(state, parent.id) : null);
    return { gone, weight, rows: full.map((x, i) => {
      const { load, task } = x, w = task && !kept.includes(task) ? task.bet.weight : weight;
      const bet = task && !x.changed ? scale(task, w)
        : load.end && load.end > now ? E().computeBet(state, load, now, rest.concat(full.filter((y, j) => j !== i && y.load.end).map((y) => y.load)), w) : null;
      return Object.assign({}, x.row, { path: load.path, end: load.end, ownEnd: !!x.row.end && load.end === x.row.end, task, changed: x.changed, bet });
    }) };
  }

  /** Elo it costs to remove these steps: nothing while they are fresh, otherwise the same as giving up. */
  const removalCost = (state, list, now) => list.reduce((s, t) => s + (isFree(state, t, now) ? 0 : E().lossOf(t.bet)), 0);

  /** Save an edited step list. Checks everything first, so a refused edit changes nothing. */
  function editSteps(state, parent, rows, now, fallbackEnd) {
    const live = parent.status === 'open';
    const parentEnd = live ? DY.session.taskEnd(state, parent) : null;
    if (live && parentEnd <= now) throw new Error('Settle this bet before changing its steps');
    if (rows.some((r) => !String(r.title || '').trim())) throw new Error('Every step needs a name');
    const p = plan(state, parent, rows, now, parentEnd, fallbackEnd);
    for (const r of p.rows) {
      if (!r.bet) throw new Error('Every step needs a deadline in the future');
      if (!r.task || !r.changed) continue;
      if (timeLocked(r.task, now)) throw new Error(`The time for “${r.task.title}” is fixed now`);
      const b = budget(state, Object.assign({}, r.task, { estimateMin: r.estimateMin || null }), steps(state, r.task.id).filter((s) => s.status === 'open'), now, r.end);
      if (b.max != null && b.used > b.max) throw new Error(`The steps of “${r.task.title}” need more time than that`);
    }
    if (budget(state, parent, rows, now, parentEnd || Math.max(0, ...p.rows.map((r) => r.end))).over) throw new Error('The steps take longer than the whole task');

    let cost = 0;
    for (const t of p.gone) {
      if (isFree(state, t, now)) t.status = 'cancelled';
      else cost -= E().resolve(state, t, 0, total(t, now) || null, now, 'gave up');
    }
    const added = [];
    for (const r of p.rows) {
      if (r.task) { Object.assign(r.task, { title: r.title.trim(), estimateMin: r.estimateMin || null, bet: r.bet }); continue; }
      const path = DY.tree.canonical(state.tree, r.path);
      DY.tree.ensurePath(state.tree, path);
      const onSession = live && parent.sessionId && !r.ownEnd;
      added.push(create(state, { title: r.title.trim(), path, estimateMin: r.estimateMin || null, deadline: onSession ? null : r.end,
        sessionId: onSession ? parent.sessionId : null, parentId: parent.id, bet: r.bet }, now));
    }
    return { added, removed: p.gone, cost };
  }

  /** Add steps, keeping the open ones as they are. */
  function split(state, parent, specs, now, fallbackEnd) {
    const open = steps(state, parent.id).filter((s) => s.status === 'open').map((s) => ({ id: s.id, title: s.title, estimateMin: s.estimateMin }));
    return editSteps(state, parent, open.concat(specs), now, fallbackEnd).added;
  }

  DY.tasks = { byId, next, total, isDue, steps, progress, attempts, kin, others, create, replanBet, extendCost, extend, retry,
    isFree, timeLocked, reweigh, budget, plan, removalCost, editSteps, split };
})(window.DY);
