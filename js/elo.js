/* Elo math + the app's bet on a task. */
(function (DY) {
  const MIN = 60000;
  const PARALLEL_WEIGHT = 0.5;   // overlapping bets share attention, not purely sequential
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  const prob = (rUser, rTask) => 1 / (1 + Math.pow(10, (rTask - rUser) / 400));
  const kFor = (state) => (state.user.games < 20 ? 40 : (state.settings.k || 32));
  /** 0 at half the window, +200 at the full window (~24% for an even match), saturating at +500. */
  const tightAdj = (tightness) => clamp(200 * Math.log2(Math.max(tightness, 1e-6) / 0.5), -200, 500);

  function spentMin(task, now) {
    if (!task.timer) return 0;
    return (task.timer.spentMs + (task.timer.since ? now - task.timer.since : 0)) / MIN;
  }

  /**
   * t: { title, path, estimateMin, end(ms), spentMin? }
   * others: competing open bets / batch drafts in the same shape.
   */
  function computeBet(state, t, now, others) {
    const sh = DY.tree.shrunk(state.tree, t.path || []);
    const raw = Math.max(1, (t.end - now) / MIN);
    let load = 0;
    const competing = [];
    for (const o of others || []) {
      if (!o.end || o.end > t.end || !o.estimateMin) continue;
      const rem = Math.max(0, o.estimateMin - (o.spentMin || 0));
      if (!rem) continue;
      load += rem * DY.tree.shrunk(state.tree, o.path || []).overrun * PARALLEL_WEIGHT;
      competing.push(o.title);
    }
    const available = Math.max(raw - load, raw * 0.1);
    const need = Math.max(1, t.estimateMin - (t.spentMin || 0)) * sh.overrun;
    const tightness = need / available;
    const adj = tightAdj(tightness);
    const rTask = sh.rating + adj;
    const rUser = state.user.elo;
    const p = prob(rUser, rTask);
    const k = kFor(state);
    return {
      p, rTask, rUser, k, win: k * (1 - p), lose: k * p,
      basis: { nodePath: sh.nodePath, n: sh.n, winRate: sh.winRate, rating: sh.rating, overrun: sh.overrun,
        tightness, available, raw, load, competing, adj },
    };
  }

  function verdict(p) {
    const pct = Math.round(p * 100);
    if (p < 0.5) return `I give you ${pct}%. I'm betting against you.`;
    if (p < 0.65) return `${pct}%. Coin flip, I'm watching.`;
    return `${pct}%. Fine, I'd back you.`;
  }

  /** S: 1 win, 0 loss. Returns Elo delta. */
  function resolve(state, task, S, actualMin, now, reason) {
    const { p, k } = task.bet;
    const delta = k * (S - p);
    state.user.elo += delta;
    state.user.games += 1;
    state.user.history.push({ t: now, elo: state.user.elo });
    if (state.user.history.length > 500) state.user.history.shift();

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
    task.eloDelta = delta;
    task.reason = reason || (S ? 'done' : 'gave up');
    return delta;
  }

  DY.elo = { prob, kFor, tightAdj, spentMin, computeBet, verdict, resolve, PARALLEL_WEIGHT };
})(window.DY);
