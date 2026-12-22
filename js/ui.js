/* Pure-ish render helpers: state in, HTML strings out. Events live in app.js. */
(function (DY) {
  const D = DY.dates, T = DY.tree;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pathAttr = (p) => esc(encodeURIComponent(JSON.stringify(p)));
  const readPath = (s) => JSON.parse(decodeURIComponent(s));
  const pct = (p) => Math.round(p * 100) + '%';
  const signed = (x) => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x));
  const ic = DY.icon;
  const ICON = { category: 'sell', estimate: 'timer', deadline: 'event', date: 'event', time: 'schedule' };

  /** M3 filled text field with a floating label. attrs: raw attributes for the input. */
  const field = (label, attrs, value, example) => `<label class="tf"><input type="text" autocomplete="off" ${attrs} value="${esc(value)}" placeholder="${esc(example || ' ')}"><span>${esc(label)}</span></label>`;

  function sparkline(history) {
    const pts = history.slice(-30).map((h) => h.elo);
    if (pts.length < 2) return '';
    const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
    const d = pts.map((v, i) => `${i ? 'L' : 'M'}${(i / (pts.length - 1) * 62 + 1).toFixed(1)},${(18 - (v - min) / span * 16).toFixed(1)}`).join('');
    return `<path d="${d}"/>`;
  }

  /** Path label with the levels that don't exist yet marked. */
  const pathHTML = (path, newFrom) => path.map((s, i) => (i >= newFrom ? `<b class="new">+ ${esc(s)}</b>` : esc(s))).join(' › ');

  // ---------- input highlighting ----------
  function backdrop(text, analysis) {
    if (!analysis) return esc(text) + '\n';
    const marks = analysis.tokens.map((t) => ({ s: t.start, e: t.end, cls: 'tk-' + t.type + (t.ignored ? ' ign' : '') }))
      .concat(analysis.splits.filter((s) => s.active).map((s) => ({ s: s.at, e: s.end, cls: 'tk-split' })))
      .sort((a, b) => a.s - b.s);
    let out = '', pos = 0;
    for (const m of marks) {
      if (m.s < pos) continue;
      out += esc(text.slice(pos, m.s)) + `<mark class="${m.cls}">${esc(text.slice(m.s, m.e))}</mark>`;
      pos = m.e;
    }
    return out + esc(text.slice(pos)) + '\n';
  }

  // ---------- draft cards ----------
  function recognized(text, a) {
    const toks = a.tokens.map((t) => `<button type="button" class="chip tok ${t.ignored ? 'ign' : ''}" data-act="tok" data-key="${esc(t.key)}"
        title="${t.ignored ? 'Parse again' : 'Treat as plain text'}">${ic(ICON[t.type])}${esc(t.text.trim())}${ic(t.ignored ? 'undo' : 'close')}</button>`);
    const splits = a.splits.map((s) => {
      const before = text.slice(0, s.at).trim().split(/\s+/).pop() || '';
      const after = text.slice(s.end).trim().split(/\s+/)[0] || '';
      return `<button type="button" class="chip tok ${s.active ? 'on' : ''}" data-act="split" data-at="${s.at}"
        title="${s.active ? 'Join into one task' : 'Split into two tasks'}">${ic(s.active ? 'content_cut' : 'add')}…${esc(before)} ${esc(s.word)} ${esc(after)}…</button>`;
    });
    if (!toks.length && !splits.length) return '';
    return `<div class="recog"><div class="recog-h">What I understood. Tap to undo.</div><div class="chips">${toks.join('')}${splits.join('')}</div></div>`;
  }

  function catSection(e, i) {
    const label = esc(T.label(e.path));
    switch (e.catMode) {
      case 'explicit': return `<button type="button" class="chip cat" data-act="pick-cat" data-i="${i}">${ic('sell')}${label}</button>`;
      case 'auto': return `<button type="button" class="chip cat" data-act="pick-cat" data-i="${i}">${ic('sell')}${label} <small>auto</small></button>`;
      case 'chosen': return `<button type="button" class="chip cat" data-act="pick-cat" data-i="${i}">${ic('sell')}${label}</button>`;
      default: return '';
    }
  }

  function catAsk(e, i) {
    if (e.path) return '';
    if (e.catMode === 'create') {
      return `<div class="ask"><div class="ask-h">New category <b>${esc(T.label(e.explicit.path))}</b>?</div>
        <div class="grid-chips"><button type="button" class="chip on" data-act="set-cat" data-i="${i}" data-path="${pathAttr(e.explicit.path)}">Create it</button>
        <button type="button" class="chip" data-act="pick-cat" data-i="${i}">Pick another…</button></div></div>`;
    }
    const opts = e.catMode === 'ambiguous'
      ? e.explicit.options.map((p) => ({ path: p, reasons: ['matches #' + e.explicit.path.join('/')] }))
      : e.suggestions;
    const head = e.catMode === 'ambiguous' ? 'Which one did you mean?'
      : e.suggestions.unknown ? `Where does “${esc(e.suggestions.unknown)}” belong?` : 'Where does this belong?';
    const rows = opts.map((s) => `<button type="button" class="sug" data-act="set-cat" data-i="${i}" data-path="${pathAttr(s.path)}">
        <span>${pathHTML(s.path, s.newFrom == null ? s.path.length : s.newFrom)}<span class="why">${esc((s.reasons || []).join(' · '))}</span></span></button>`).join('');
    return `<div class="ask"><div class="ask-h">${head}</div><div class="sugs">${rows}
      <button type="button" class="sug" data-act="pick-cat" data-i="${i}"><span>Edit or pick another…</span>${ic('chevron_right')}</button></div></div>`;
  }

  function estSection(e, i, open) {
    const chips = [15, 30, 60, 120, 240].map((m) => `<button type="button" class="chip ${e.estimateMin === m ? 'on' : ''}" data-act="set-est" data-i="${i}" data-min="${m}">${D.fmtDur(m)}</button>`).join('') +
      `<button type="button" class="chip" data-act="custom-est" data-i="${i}">Custom…</button>`;
    const label = e.estimateMin ? D.fmtDur(e.estimateMin) : e.usualMin ? `usually ~${D.fmtDur(e.usualMin)}` : 'Add estimate';
    return {
      chip: `<button type="button" class="chip est ${e.estimateMin ? '' : 'dashed'}" data-act="toggle-est" data-i="${i}">${ic('timer')}${label}</button>`,
      panel: open ? `<div class="ask"><div class="ask-h">Estimate (optional)</div><div class="grid-chips">${chips}</div></div>` : '',
    };
  }

  function dlSection(e, i, open, state, now) {
    const sess = DY.session.active(state, now.getTime());
    const opts = [['30m', 30], ['1h', 60], ['2h', 120]].map(([l, m]) => `<button type="button" class="chip" data-act="set-dl" data-i="${i}" data-in="${m}">in ${l}</button>`).join('') +
      `<button type="button" class="chip" data-act="set-dl" data-i="${i}" data-eod="0">today</button>` +
      `<button type="button" class="chip" data-act="set-dl" data-i="${i}" data-eod="1">tomorrow</button>` +
      (e.deadline || e.newSessionMin ? `<button type="button" class="chip" data-act="set-dl" data-i="${i}" data-none="1">${sess ? 'this session' : 'no deadline'}</button>` : '');
    const panel = (title) => `<div class="ask"><div class="ask-h">${title}</div><div class="grid-chips">${opts}</div></div>`;
    if (e.deadline) {
      const left = e.deadline - now;
      const warn = left <= 0;
      return {
        chip: `<button type="button" class="chip dl ${warn ? 'warn' : ''}" data-act="toggle-dl" data-i="${i}">${ic('event')}${esc(D.fmtWhen(e.deadline, now))}
          <small>${warn ? 'passed' : D.fmtLeft(left) + ' left'}${e.inherited ? ' · same as previous' : ''}</small></button>`,
        panel: open || warn ? panel('Deadline') : '',
      };
    }
    if (sess) {
      return {
        chip: `<button type="button" class="chip dl" data-act="toggle-dl" data-i="${i}">${ic('hourglass_top')}this session <small>${D.fmtLeft(e.end - now)} left</small></button>`,
        panel: open ? panel('Deadline') : '',
      };
    }
    const sessChips = [60, 120, 240].map((m) => `<button type="button" class="chip on" data-act="set-session" data-i="${i}" data-min="${m}">${D.fmtDur(m)} session</button>`).join('');
    if (e.newSessionMin) {
      return {
        chip: `<button type="button" class="chip dl" data-act="toggle-dl" data-i="${i}">${ic('hourglass_top')}${D.fmtDur(e.newSessionMin)} session <small>starts with the bet</small></button>`,
        panel: open ? panel('Deadline') : '',
      };
    }
    return { chip: '', panel: `<div class="ask"><div class="ask-h">By when? Pick a deadline…</div><div class="grid-chips">${opts}</div>
      <div class="ask-h" style="margin-top:16px">…or a session that starts with the bet</div><div class="grid-chips">${sessChips}</div></div>` };
  }

  function whyText(b, estimateMin) {
    const x = b.basis;
    const time = x.need == null ? "I don't know how long this takes, so time isn't part of my odds."
      : `${x.usual ? 'Going by your usual time' : `You usually take ×${x.overrun.toFixed(2)} your estimate`}, about ${D.fmtDur(x.need)} of work is left and you have ${D.fmtDur(x.available)}
        (${D.fmtDur(x.raw)} window${x.load ? `, minus ${D.fmtDur(x.load)} for ${x.competing.map(esc).join(', ')} running in parallel` : ''}).
        Time pressure ${x.adj >= 0 ? '+' : ''}${Math.round(x.adj)}.`;
    const past = [x.progress ? `${pct(x.progress)} done already makes it easier.` : '', x.stuck ? 'Trying again without progress makes it harder.' : ''].join(' ');
    return `<div class="whytext">Based on <b>${esc(T.label(x.nodePath))}</b>: ${x.n ? `${x.n} past bets, ${pct(x.winRate)} won` : 'no history yet, so I use its parent'} · difficulty ${Math.round(x.rating)} vs your form ${Math.round(b.rUser)}.<br>
      ${time} ${past}<br>${b.p < 0.5 ? 'Below 50% you risk more than you can win: I warned you.' : ''}
      ${estimateMin ? `Track your time and land within 25% of the estimate: ${signed(b.win * 1.25)} instead of ${signed(b.win)}.` : 'Add an estimate and hit it with the timer to win 25% more.'}</div>`;
  }

  const stakes = (b) => `win <b class="win">${signed(b.win)}</b> · lose <b class="loss">${signed(-b.lose)}</b>`;

  /** Odds + stakes. tail: extra HTML after the stakes. */
  const odds = (b, tail, below) => `<div class="betbox ${b.p < 0.5 ? 'against' : 'for'}">
      <div class="pct">${pct(b.p)}</div>
      <div class="verdict">${esc(DY.elo.verdict(b.p).replace(/^\d+%\.\s*/, ''))}</div>
      <div class="stakes">${stakes(b)}${tail || ''}</div>${below || ''}</div>`;

  function betBox(e, i, whyOpen) {
    if (!e.ready) {
      const need = { category: 'a category', deadline: 'a deadline or session', future: 'a deadline in the future', steps: 'steps that fit into the task\'s time' };
      return `<div class="betbox pending">I'll place my bet once I have ${e.missing.map((m) => need[m]).join(', ')}.</div>`;
    }
    const b = e.bet;
    const fix = b.p < 0.5 && !e.steps ? `<div class="fix"><span>Improve the plan:</span>
      <button type="button" class="chip" data-act="toggle-dl" data-i="${i}">Later deadline</button>
      <button type="button" class="chip" data-act="split-draft" data-i="${i}">Split into steps</button></div>` : '';
    return odds(b, ` · <button type="button" class="link" data-act="why" data-i="${i}">${whyOpen ? 'hide' : 'why?'}</button>`,
      (whyOpen ? whyText(b, e.estimateMin) : '') + fix);
  }

  const short = (b) => `${pct(b.p)} · <b class="win">${signed(b.win)}</b>/<b class="loss">${signed(-b.lose)}</b>`;

  /** Steps with their odds, before they are placed. */
  const stepList = (list) => `<ul class="steplist">${list.map((s) => `<li><span class="nm">${esc(s.title)}</span>
      <span class="sub">${s.estimateMin ? D.fmtDur(s.estimateMin) + ' · ' : ''}${s.bet ? short(s.bet) : 'needs a deadline'}</span></li>`).join('')}</ul>`;

  function sheet(state, ui, now) {
    const a = ui.analysis;
    if (!a) return '';
    const cards = ui.eff.map((e, i) => ({ e, i })).sort((x, y) => (x.e.ready - y.e.ready) || (x.i - y.i));
    const html = cards.map(({ e, i }) => {
      const est = estSection(e, i, ui.estOpen[i]);
      const dl = dlSection(e, i, ui.dlOpen[i], state, now);
      return `<article class="draft ${e.ready ? '' : 'needs'}">
        <div class="row"><span class="title">${esc(e.title)}</span>
          <button type="button" class="icon-btn" data-act="dismiss" data-i="${i}" aria-label="Remove">${ic('close')}</button></div>
        <div class="chips">${catSection(e, i)}${est.chip}${dl.chip}</div>
        ${catAsk(e, i)}${est.panel}${dl.panel}
        ${e.steps ? `<div class="ask"><div class="ask-h">Steps</div>${stepList(e.steps)}</div>` : ''}
        ${betBox(e, i, ui.why[i])}
        <div class="actions"><button type="button" class="btn text" data-act="split-draft" data-i="${i}" ${e.path && e.end ? '' : 'disabled'}>${e.steps ? 'Edit steps' : 'Split'}</button>
          <button type="button" class="btn filled" data-act="place" data-i="${i}" ${e.ready ? '' : 'disabled'}>${e.steps ? `Take ${e.steps.length + 1} bets` : 'Take the bet'}</button></div>
      </article>`;
    }).join('');
    let multi = '';
    if (ui.eff.length > 1) {
      const ready = ui.eff.filter((e) => e.ready);
      const all = ready.length ? ready.reduce((p, e) => p * e.bet.p, 1) : null;
      const label = !ready.length ? 'Answer the questions above'
        : `Take ${ready.length === ui.eff.length ? 'all ' : ''}${ready.length} bet${ready.length === 1 ? '' : 's'}`;
      multi = `<div class="multi"><button type="button" class="btn filled" data-act="place-all" ${ready.length ? '' : 'disabled'}>${label}</button>
        ${ready.length > 1 ? `<small>All ${ready.length} done: ${pct(all)}</small>` : ''}</div>`;
    }
    return recognized(ui.text, a) + html + multi;
  }

  // ---------- views ----------
  const EXAMPLES = [
    'Finish one thing today and start another in 25 minutes',
    'Finish a task by Friday',
    'Do something tomorrow 5pm ~2h #work',
  ];

  const btn = (act, t, label, cls) => `<button type="button" class="btn ${cls || 'text'}" data-act="${act}" data-id="${t.id}">${label}</button>`;

  const leftSpan = (end, now) => `<span data-left data-end="${end}">${D.fmtLeft(end - now)} left</span>`;
  const timerBtn = (t, now, label) => {
    const run = !!t.timer.since;
    const spent = DY.tasks.total(t, now);
    return `<button type="button" class="btn timer ${run ? 'running' : ''}" data-act="timer" data-id="${t.id}" aria-label="${run ? 'Pause' : 'Start'} timer${label ? ' for ' + esc(label) : ''}">${ic(run ? 'pause' : 'play_arrow')}${label && !run && spent < 1 / 60 ? '' : `<span data-timer="${t.id}">${D.clock(spent * 60000)}</span>`}</button>`;
  };
  const splitLabel = (state, t) => (DY.tasks.steps(state, t.id).some((s) => s.status === 'open') ? 'Edit steps' : DY.tasks.steps(state, t.id).length ? 'Add steps' : 'Split');

  /** A top-level bet: title, one line of facts, the stakes, one bar, one row of buttons. The rest is behind the menu. */
  function openCard(state, t, now, stepsHTML) {
    const end = DY.session.taskEnd(state, t), due = end <= now;
    const n = DY.tasks.attempts(state, t).length, all = end - t.createdAt, g = DY.tasks.progress(state, t);
    const facts = [esc(T.label(t.path)), t.estimateMin ? D.fmtDur(t.estimateMin) : '',
      due ? 'was due ' + esc(D.fmtWhen(end, now)) : t.deadline ? 'due ' + esc(D.fmtWhen(end, now)) : 'this session', due ? '' : leftSpan(end, now), n > 1 ? `attempt ${n}` : ''].filter(Boolean).join(' · ');
    const bar = g.total ? `<div class="bar" role="img" aria-label="${g.done} of ${g.total} steps done"><i style="width:${(g.done / g.total * 100).toFixed(0)}%"></i></div>`
      : `<div class="bar" aria-hidden="true"><i data-bar data-start="${t.createdAt}" data-end="${end}" style="width:${Math.min(100, Math.max(0, (now - t.createdAt) / all * 100)).toFixed(1)}%"></i></div>`;
    return `<article class="card ${due ? 'due' : end - now < all * 0.1 ? 'urgent' : ''}" data-id="${t.id}">
      <div class="card-h"><span class="title">${esc(t.title)}</span>
        <button type="button" class="icon-btn" data-act="menu" data-id="${t.id}" aria-label="More for ${esc(t.title)}">${ic('more_vert')}</button></div>
      <div class="meta">${facts}</div>
      <div class="stake"><span class="p-badge ${t.bet.p < 0.5 ? 'against' : 'for'}" title="My odds when you took the bet">${pct(t.bet.p)}</span><span>${stakes({ win: DY.elo.winOf(t.bet), lose: DY.elo.lossOf(t.bet) })}</span></div>
      ${due ? `<div class="due-h">Time's up. Did you make it?</div><div class="meta">No answer by ${esc(D.fmtWhen(end + 24 * 3600000, now))} counts as a loss.</div>` : bar}
      <div class="act-row">${due ? btn('continue', t, 'Continue') + btn('split', t, 'Split') + btn('done', t, 'I made it', 'filled end')
        : timerBtn(t, now) + btn('split', t, splitLabel(state, t)) + btn('done', t, 'Done', 'filled end')}</div>${stepsHTML}</article>`;
  }

  /** A step: one row. Tapping it shows its actions; a step whose time is up shows them by itself. */
  function stepRow(state, t, now, view, inner) {
    const K = DY.tasks, end = DY.session.taskEnd(state, t), due = end <= now, open = view.openStep === t.id;
    const parent = K.byId(state, t.parentId), pEnd = parent && parent.status === 'open' ? DY.session.taskEnd(state, parent) : null;
    const sub = due ? "Time's up. Did you make it?" : [t.estimateMin ? D.fmtDur(t.estimateMin) : '',
      short({ p: t.bet.p, win: DY.elo.winOf(t.bet), lose: DY.elo.lossOf(t.bet) }), end !== pEnd ? leftSpan(end, now) : ''].filter(Boolean).join(' · ');
    const acts = due ? btn('done', t, 'I made it') + btn('continue', t, 'Continue') + btn('split', t, 'Split') + btn('giveup', t, 'Give up')
      : btn('split', t, splitLabel(state, t)) + btn('extend', t, 'Extend') + (K.isFree(state, t, now) ? btn('cancel', t, 'Cancel bet') : btn('giveup', t, 'Give up'));
    return `<li class="step ${due ? 'due' : ''} ${open ? 'open' : ''}"><div class="step-r">
        ${due ? '' : `<button type="button" class="icon-btn tick" data-act="done" data-id="${t.id}" aria-label="Finish ${esc(t.title)}"><i></i></button>`}
        <button type="button" class="step-main" data-act="open-step" data-id="${t.id}" aria-expanded="${open || due}"><span class="nm">${esc(t.title)}</span><span class="sub">${sub}</span></button>
        ${due ? '' : timerBtn(t, now, t.title)}</div>
      ${open || due ? `<div class="step-x"><div class="meta"><button type="button" class="link" data-act="recat" data-id="${t.id}">${esc(T.label(t.path))}</button> · ${due ? 'was due' : 'due'} ${esc(D.fmtWhen(end, now))}</div><div class="more">${acts}</div></div>` : ''}${inner}</li>`;
  }

  /** view: { openStep: id, openDone: Set of parent ids whose finished steps are shown } */
  function betsView(state, now, view) {
    view = view || { openDone: new Set() };
    const K = DY.tasks;
    const open = state.tasks.filter((t) => t.status === 'open');
    if (!open.length) {
      return `<div class="empty"><p><b>No open bets.</b><br>Type what you'll get done below and I'll bet on whether you actually will.</p>
        ${state.tree.children.length ? '' : '<button type="button" class="btn" data-act="wizard">Set up categories</button>'}
        <div class="examples">${EXAMPLES.map((x) => `<button type="button" class="example" data-act="example">${esc(x)}</button>`).join('')}</div></div>`;
    }
    // Every open bet, plus settled parents that still have open steps underneath.
    const roots = new Set();
    for (const t of open) { let r = t; for (let p = K.byId(state, r.parentId); p; p = K.byId(state, p.parentId)) r = p; roots.add(r); }
    const live = (t) => t.status === 'open' || K.steps(state, t.id).some(live);
    const soonest = (t) => Math.min(t.status === 'open' ? DY.session.taskEnd(state, t) : Infinity, ...K.steps(state, t.id).map(soonest));
    const order = (list) => list.map((t) => ({ t, at: soonest(t) })).sort((a, b) => a.at - b.at).map((x) => x.t);
    const result = (t) => `<span class="${t.status === 'won' ? 'win' : 'loss'}">${signed(t.eloDelta)}</span>`;
    const settledRow = (t) => `<li class="stepdone"><span>${ic(t.status === 'won' ? 'check' : 'close')}${esc(t.title)}</span>${result(t)}</li>`;

    const stepsOf = (parent) => {
      const all = K.steps(state, parent.id);
      if (!all.length) return '';
      const now1 = order(all.filter(live)), past = all.filter((t) => !live(t));
      const won = past.filter((t) => t.status === 'won').length, lost = past.length - won;
      return `<ul class="steps">${now1.map((t) => (t.status === 'open' ? stepRow(state, t, now, view, stepsOf(t))
        : `<li class="step"><div class="stepdone"><span>${ic(t.status === 'won' ? 'check' : 'close')}${esc(t.title)}</span>${result(t)}</div>${stepsOf(t)}</li>`)).join('')}
        ${past.length ? `<li><details data-done="${parent.id}" ${view.openDone.has(parent.id) ? 'open' : ''}><summary>${ic('chevron_right')}${[won ? `${won} done` : '', lost ? `${lost} lost` : ''].filter(Boolean).join(' · ')}</summary><ul>${past.map(settledRow).join('')}</ul></details></li>` : ''}</ul>`;
    };
    return `<h2>Open bets · ${open.length}</h2>` + order([...roots]).map((t) => (t.status === 'open' ? openCard(state, t, now, stepsOf(t))
      : `<article class="card"><div class="row"><span class="title">${esc(t.title)}</span>${result(t)}</div>
        <div class="meta">${t.status === 'won' ? 'Done' : 'Lost, now going step by step'} · ${esc(T.label(t.path))}</div>
        <div class="act-row">${btn('split', t, splitLabel(state, t))}</div>${stepsOf(t)}</article>`)).join('');
  }

  function historyView(state, now) {
    const K = DY.tasks;
    const settled = (t) => t.status === 'won' || t.status === 'lost';
    const done = state.tasks.filter(settled);
    const w = done.filter((t) => t.status === 'won').length;
    const right = done.filter((t) => (t.bet.p >= 0.5) === (t.status === 'won')).length;
    const peak = Math.max(...state.user.history.map((h) => h.elo));
    const stats = `<div class="stats">
      <div class="stat"><b>${w}–${done.length - w}</b><span>your record</span></div>
      <div class="stat"><b>${done.length ? pct(right / done.length) : '–'}</b><span>my calls right</span></div>
      <div class="stat"><b>${Math.round(peak)}</b><span>peak Elo</span></div></div>`;
    if (!done.length) return stats + `<div class="empty">Resolved bets show up here.</div>`;
    const line = (t) => `${t.status === 'won' ? 'Done' : t.reason === 'expired' ? 'Expired' : t.reason === 'continued' ? 'Ran out of time' : 'Gave up'} · I gave you ${pct(t.bet.p)}${t.bonus ? ' · good estimate +25%' : ''}${t.paid ? ` · ${Math.round(t.paid)} spent on extending` : ''}`;
    // One card per task: its latest settled attempt, with the earlier ones underneath.
    const latest = done.filter((t) => { const n = K.next(state, t); return !n || !settled(n); }).sort((a, b) => b.resolvedAt - a.resolvedAt);
    return stats + `<h2>History</h2>` + latest.map((t) => {
      const all = K.attempts(state, t), past = all.filter(settled), parent = K.byId(state, t.parentId);
      const sum = past.reduce((s, x) => s + x.eloDelta, 0), again = K.next(state, t);
      const g = K.progress(state, t);
      return `<article class="card">
      <div class="row"><span class="title">${esc(t.title)}</span><span class="${sum >= 0 ? 'win' : 'loss'}">${signed(sum)}</span></div>
      <div class="meta">${line(t)} · ${esc(T.label(t.path))}
        ${t.actualMin ? ` · took ${D.fmtDur(t.actualMin)}${t.estimateMin ? ' of ' + D.fmtDur(t.estimateMin) : ''}` : ''} · ${esc(D.fmtWhen(t.resolvedAt, now))}${parent ? ` · step of ${esc(parent.title)}` : ''}${g.total ? ` · ${g.done} of ${g.total} steps done` : ''}</div>
      ${past.length > 1 ? `<ol class="attempts">${past.map((x) => `<li><span>${line(x)}</span><span class="${x.eloDelta >= 0 ? 'win' : 'loss'}">${signed(x.eloDelta)}</span></li>`).join('')}</ol>` : ''}
      ${again ? '<div class="meta">Trying again now.</div>' : t.status === 'lost' ? `<div class="more">${btn('repeat', t, 'Repeat')}${g.open ? '' : btn('split', t, 'Split')}</div>` : ''}</article>`;
    }).join('');
  }

  function nodeStats(n, sh) {
    const parts = [n.n ? `${n.n} · ${pct(n.wins / n.n)}` : 'new', `R${Math.round(sh.rating)}`, `×${sh.overrun.toFixed(1)}`];
    if (sh.medianMin) parts.push('~' + D.fmtDur(sh.medianMin));
    return parts.join(' · ');
  }

  function tagLine(node) {
    const tags = DY.cat.cloud(node);
    if (!tags.length) return '';
    return `<span class="tagline">${tags.slice(0, 6).map((x) => esc(x.label)).join(' · ')}${tags.length > 6 ? ` +${tags.length - 6}` : ''}</span>`;
  }

  function treeView(state, closed) {
    const walk = (node, path) => {
      if (!node.children.length) return '';
      return '<ul>' + node.children.map((c) => {
        const p = path.concat(c.name);
        const sh = T.shrunk(state.tree, p);
        const row = `<div class="node"><span class="tw">${c.children.length ? ic('chevron_right') : ''}</span><span class="tx"><span class="nm">${esc(c.name)}</span>
          <span class="st">${nodeStats(c, sh)}</span>${tagLine(c)}</span>
          <button type="button" class="icon-btn" data-act="node-menu" data-path="${pathAttr(p)}" aria-label="Edit ${esc(c.name)}">${ic('more_vert')}</button></div>`;
        if (!c.children.length) return `<li>${row}</li>`;
        return `<li><details data-node="${c.id}" ${closed.has(c.id) ? '' : 'open'}><summary>${row}</summary>${walk(c, p)}</details></li>`;
      }).join('') + '</ul>';
    };
    const rsh = T.shrunk(state.tree, []);
    return `<h2>Experience tree</h2>
      <p class="legend">bets · win % · difficulty R · overrun × · typical time. New categories borrow from their parent until they have history. Small words are the tags I recognize each one by; edit them in the ⋮ menu.</p>
      <div class="node"><span class="tx"><span class="nm">All</span><span class="st">${nodeStats(state.tree, rsh)}</span></span>
        <button type="button" class="icon-btn" data-act="add-root" aria-label="Add category">${ic('add')}</button></div>
      <div class="tree">${walk(state.tree, [])}</div>
      ${state.tree.children.length ? '' : '<div class="empty">No categories yet. Run the setup, or just type a task and I\'ll suggest some.</div>'}
      <div class="settings"><button type="button" class="btn" data-act="wizard">Setup wizard</button>
        <button type="button" class="btn outlined" data-act="export">Export</button>
        <button type="button" class="btn outlined" data-act="import">Import</button>
        <button type="button" class="btn text danger" data-act="reset">Reset</button></div>
      ${window.DY_VERSION ? `<p class="version">Version ${window.DY_VERSION}</p>` : ''}`;
  }

  DY.ui = { EXAMPLES, esc, field, pathHTML, pathAttr, readPath, pct, signed, sparkline, backdrop, odds, short, sheet, betsView, historyView, treeView };
})(window.DY);
