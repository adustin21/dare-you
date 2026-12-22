/* Sessions + expiry of open bets. */
(function (DY) {
  const MIN = 60000;
  const ANSWER_MS = 24 * 60 * MIN;

  function endTime(s) {
    const planned = s.start + s.plannedMin * MIN;
    return s.end ? Math.min(s.end, planned) : planned;
  }

  function active(state, now) {
    now = now || Date.now();
    const s = state.sessions[state.sessions.length - 1];
    return s && !s.end && endTime(s) > now ? s : null;
  }

  function activeEnd(state, now) { const s = active(state, now); return s ? endTime(s) : null; }

  function start(state, minutes, now, source) {
    now = now || Date.now();
    const cur = active(state, now);
    if (cur) return cur;
    const s = { id: DY.store.uid(), start: now, plannedMin: minutes, end: null, source: source || 'manual' };   // source: room for Focusmate later
    state.sessions.push(s);
    return s;
  }

  function stop(state, now) {
    const s = active(state, now);
    if (s) s.end = now || Date.now();
    return s;
  }

  function taskEnd(state, t) {
    if (t.deadline) return t.deadline;
    const s = state.sessions.find((x) => x.id === t.sessionId);
    return s ? endTime(s) : null;
  }

  /**
   * Close finished sessions. A bet whose time is up waits for your answer; after a day without one it's a loss.
   * Returns { due, lost, changed }: bets that just ran out, bets that were just lost, and whether to save.
   */
  function tick(state, now) {
    now = now || Date.now();
    const due = [], lost = [];
    let changed = false;
    for (const s of state.sessions) if (!s.end && endTime(s) <= now) { s.end = endTime(s); changed = true; }
    for (const t of state.tasks) {
      if (t.status !== 'open') continue;
      const end = taskEnd(state, t);
      if (end == null || end > now) continue;
      if (t.timer.since) { t.timer.spentMs += Math.max(0, end - t.timer.since); t.timer.since = null; changed = true; }
      if (end + ANSWER_MS <= now) {
        const spent = DY.tasks.total(t, now);
        DY.elo.resolve(state, t, 0, spent > 0.5 ? spent : null, now, 'expired');
        lost.push(t);
      } else if (!t.dueSeen) { t.dueSeen = true; due.push(t); }
    }
    return { due, lost, changed: changed || !!(due.length || lost.length) };
  }

  DY.session = { endTime, active, activeEnd, start, stop, taskEnd, tick };
})(window.DY);
