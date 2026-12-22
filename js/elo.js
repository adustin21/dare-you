/*
 * Elo math + the app's bet on a task.
 * user.elo   the visible score. Losing a bet I warned you about costs more than plain Elo would charge.
 * user.skill hidden, plain Elo. Only this one sets the odds, so punishing bad plans never distorts them.
 */
(function (DY) {
  const MIN = 60000;
  const PARALLEL_WEIGHT = 0.5;   // overlapping bets share attention, not purely sequential
  const FLOOR = 100;
  const STUCK = 75;              // difficulty added each time you replan without having moved forward
  const PROGRESS = 200;          // difficulty removed as reported progress goes from 0 to 1
  const BONUS = 0.25, BONUS_WITHIN = 0.25;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  const prob = (rUser, rTask) => 1 / (1 + Math.pow(10, (rTask - rUser) / 400));
  /** Big swings while I'm still finding your level: 80 at first, 57 after 5 bets, 31 after 20, settling at 24. */
  const kFor = (state) => 24 + 56 * Math.pow(0.9, state.user.games);
  /** 0 at half the window, +200 at the full window (~24% for an even match), saturating at +500. */
  const tightAdj = (tightness) => clamp(200 * Math.log2(Math.max(tightness, 1e-6) / 0.5), -200, 500);

  const winOf = (bet) => (bet.win != null ? bet.win : bet.k * (1 - bet.p));
  const lossOf = (bet) => (bet.lose != null ? bet.lose : bet.k * Math.max(bet.p, 1 - bet.p));

  function spentMin(task, now) {
    if (!task.timer) return 0;
    return (task.timer.spentMs + (task.timer.since ? now - task.timer.since : 0)) / MIN;
  }

  /** Minutes of work left, or null when neither you nor the category's history can say. */
  function workLeft(state, t, sh) {
    sh = sh || DY.tree.shrunk(state.tree, t.path || []);
    const base = t.base || { progress: 0, min: 0 };
    let all = t.estimateMin ? t.estimateMin * sh.overrun : sh.medianMin;
    if (base.progress > 0 && base.min >= 5) {           // you've shown your real pace on this very task
      const pace = base.min / base.progress;
      all = all == null ? pace : (all + pace) / 2;
    }
    if (all == null) return null;
    return Math.max(0, all * (1 - base.progress) - (t.spentMin || 0) * (t.estimateMin ? sh.overrun : 1));
  }

  /**
   * t: { title, path, estimateMin|null, end(ms), spentMin?, base?, stuck? }
   * others: competing open bets / batch drafts in the same shape (coveredMin: work already counted through steps).
   * weight: share of a normal stake (steps carry less than 1).
   */
  function computeBet(state, t, now, others, weight) {
    const sh = DY.tree.shrunk(state.tree, t.path || []);
    const raw = Math.max(1, (t.end - now) / MIN);
    let load = 0;
    const competing = [];
    for (const o of others || []) {
      if (!o.end || o.end > t.end || o.end <= now) continue;
      const rem = (workLeft(state, o) || 0) - (o.coveredMin || 0);
      if (rem <= 0) continue;
      load += rem * PARALLEL_WEIGHT;
      competing.push(o.title);
    }
    const available = Math.max(raw - load, raw * 0.1);
    const left = workLeft(state, t, sh);
    const need = left == null ? null : Math.max(1, left);
    const tightness = need == null ? null : need / available;
    const adj = need == null ? 0 : tightAdj(tightness);
    const progress = t.base ? t.base.progress : 0;
    const past = STUCK * (t.stuck || 0) - PROGRESS * progress;
    const rTask = sh.rating + adj + past;
    const rUser = state.user.skill;
    const p = prob(rUser, rTask);
    const w = weight == null ? 1 : weight;
    const k = kFor(state) * w;
    return {
      p, rTask, rUser, k, weight: w, win: k * (1 - p), lose: k * Math.max(p, 1 - p),
      basis: { nodePath: sh.nodePath, n: sh.n, winRate: sh.winRate, rating: sh.rating, overrun: sh.overrun, need, usual: !t.estimateMin,
        tightness, available, raw, load, competing, adj, past, progress, stuck: t.stuck || 0 },
    };
  }

  function verdict(p) {
    const pct = Math.round(p * 100);
    if (p < 0.5) return `I give you ${pct}%. I'm betting against you.`;
    if (p < 0.65) return `${pct}%. Coin flip, I'm watching.`;
    return `${pct}%. Fine, I'd back you.`;
  }

  /** Change the visible rating, respecting the floor. Returns the change that was really applied. */
  function adjust(state, delta, now) {
    const before = state.user.elo;
    state.user.elo = Math.max(Math.min(FLOOR, before), before + delta);
    state.user.history.push({ t: now, elo: state.user.elo });
    if (state.user.history.length > 500) state.user.history.shift();
    return state.user.elo - before;
  }

  /** Did the tracked time land close to the estimate? Self-reported times don't count. */
  function goodPlan(task, now) {
    const tracked = (task.carriedMin || 0) + spentMin(task, now);
    return !!task.estimateMin && tracked >= 1 && Math.abs(tracked / task.estimateMin - 1) <= BONUS_WITHIN;
  }

  /** S: 1 win, 0 loss. actualMin: total over all attempts, or null. Returns the change in the visible rating. */
  function resolve(state, task, S, actualMin, now, reason) {
    const { p, k } = task.bet;
    const bonus = S === 1 && goodPlan(task, now);
    const delta = adjust(state, S ? winOf(task.bet) * (bonus ? 1 + BONUS : 1) : -lossOf(task.bet), now);
    state.user.skill += k * (S - p);
    state.user.games += task.bet.weight == null ? 1 : task.bet.weight;

    let ratio = null;
    if (actualMin != null && task.estimateMin) {
      ratio = actualMin / task.estimateMin;
      if (!S && ratio < 1) ratio = null; // an unfinished task only tells us something if it already overran
    }
    DY.tree.record(state.tree, task.path, S, (k / 2) * (S - p), ratio, actualMin);

    if (task.timer) { task.timer.spentMs = spentMin(task, now) * MIN; task.timer.since = null; }
    task.status = S ? 'won' : 'lost';
    task.resolvedAt = now;
    task.actualMin = actualMin;
    task.eloDelta = delta - (task.paid || 0);   // what the whole bet cost or earned, extensions included
    task.bonus = bonus;
    task.reason = reason || (S ? 'done' : 'gave up');
    return delta;
  }

  DY.elo = { prob, kFor, tightAdj, winOf, lossOf, spentMin, workLeft, computeBet, verdict, adjust, goodPlan, resolve, PARALLEL_WEIGHT, FLOOR };
})(window.DY);
