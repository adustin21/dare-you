/* Sessions + expiry of open bets. */
(function (DY) {
  const MIN = 60000;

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

  function start(state, minutes, now) {
    now = now || Date.now();
    const cur = active(state, now);
    if (cur) return cur;
    const s = { id: DY.store.uid(), start: now, plannedMin: minutes, end: null };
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

  /** Close finished sessions, auto-lose expired bets. Returns the tasks that just expired. */
  function tick(state, now) {
    now = now || Date.now();
    for (const s of state.sessions) if (!s.end && endTime(s) <= now) s.end = endTime(s);
    const expired = [];
    for (const t of state.tasks) {
      if (t.status !== 'open') continue;
      const end = taskEnd(state, t);
      if (end != null && end <= now) {
        const spent = DY.elo.spentMin(t, end);
        DY.elo.resolve(state, t, 0, spent > 0.5 ? spent : null, now, 'expired');
        expired.push(t);
      }
    }
    return expired;
  }

  DY.session = { endTime, active, activeEnd, start, stop, taskEnd, tick };
})(window.DY);
