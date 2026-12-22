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
  /** Weight for each open step after adding `add` more. Finished steps have used up their share. */
  function stepWeight(state, parent, add, live) {
    const first = parent.id ? state.tasks.filter((t) => t.parentId === parent.id && !t.prevId && t.status !== 'cancelled') : [];
    const open = first.filter((t) => t.status === 'open');
    const used = first.filter((t) => t.status !== 'open').reduce((s, t) => s + t.bet.weight, 0);
    const pool = parent.bet.weight * (live ? LIVE_POOL : PLAN_POOL);
    return { weight: Math.max(0, pool - used) / Math.max(1, open.length + add), open };
  }

  /**
   * Price steps without saving them. parent may be a draft: { path, bet: { weight: 1 } }.
   * parentEnd: deadline of a live parent (steps can't outlast it), or null when the parent is already lost.
   */
  function priceSteps(state, parent, specs, now, parentEnd, fallbackEnd) {
    const { weight } = stepWeight(state, parent, specs.length, parentEnd != null);
    const full = specs.map((s) => {
      let end = s.end || parentEnd || fallbackEnd || null;
      if (end && parentEnd) end = Math.min(end, parentEnd);
      return Object.assign({}, s, { path: s.path || parent.path, end, ownEnd: !!s.end && end === s.end });
    });
    const rest = others(state, now, parent.id ? new Set([...kin(state, parent.id)].filter((id) => !steps(state, parent.id).some((s) => s.id === id))) : null);
    return full.map((s, i) => Object.assign(s, {
      bet: s.end && s.end > now ? E().computeBet(state, s, now, rest.concat(full.filter((x, j) => j !== i && x.end)), weight) : null,
    }));
  }

  function split(state, parent, specs, now, fallbackEnd) {
    const live = parent.status === 'open';
    const parentEnd = live ? DY.session.taskEnd(state, parent) : null;
    if (live && parentEnd <= now) throw new Error('Settle this bet before splitting it');
    const priced = priceSteps(state, parent, specs, now, parentEnd, fallbackEnd);
    if (!priced.length || priced.some((s) => !s.bet)) throw new Error('Every step needs a deadline in the future');
    const { weight, open } = stepWeight(state, parent, priced.length, live);
    for (const t of open) {
      const f = t.bet.weight ? weight / t.bet.weight : 0;
      t.bet.weight = weight;
      for (const key of ['k', 'win', 'lose']) t.bet[key] *= f;
    }
    return priced.map((s) => {
      const path = DY.tree.canonical(state.tree, s.path);
      DY.tree.ensurePath(state.tree, path);
      const onSession = live && parent.sessionId && !s.ownEnd;
      return create(state, { title: s.title, path, estimateMin: s.estimateMin || null, deadline: onSession ? null : s.end,
        sessionId: onSession ? parent.sessionId : null, parentId: parent.id, bet: s.bet }, now);
    });
  }

  DY.tasks = { byId, next, total, isDue, steps, progress, attempts, kin, others, create, replanBet, extendCost, extend, retry, priceSteps, split };
})(window.DY);
