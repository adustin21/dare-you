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
    if (e.estMode === 'ask') return { chip: '', panel: `<div class="ask"><div class="ask-h">How long will it take?</div><div class="grid-chips">${chips}</div></div>` };
    const sug = e.estMode === 'suggested';
    return {
      chip: `<button type="button" class="chip est ${sug ? 'dashed' : ''}" data-act="toggle-est" data-i="${i}">${ic('timer')}${sug ? '~' : ''}${D.fmtDur(e.estimateMin)}${sug ? ' <small>guess</small>' : ''}</button>`,
      panel: open ? `<div class="ask"><div class="ask-h">Estimate</div><div class="grid-chips">${chips}</div></div>` : '',
    };
  }

  function dlSection(e, i, open, state, now) {
    const sess = DY.session.active(state, now.getTime());
    const opts = [['30m', 30], ['1h', 60], ['2h', 120]].map(([l, m]) => `<button type="button" class="chip" data-act="set-dl" data-i="${i}" data-in="${m}">in ${l}</button>`).join('') +
      `<button type="button" class="chip" data-act="set-dl" data-i="${i}" data-eod="0">today</button>` +
      `<button type="button" class="chip" data-act="set-dl" data-i="${i}" data-eod="1">tomorrow</button>` +
      (e.deadline ? `<button type="button" class="chip" data-act="set-dl" data-i="${i}" data-none="1">${sess ? 'this session' : 'no deadline'}</button>` : '');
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
    const sessChips = [60, 120, 240].map((m) => `<button type="button" class="chip on" data-act="start-session" data-min="${m}">${D.fmtDur(m)} session</button>`).join('');
    return { chip: '', panel: `<div class="ask"><div class="ask-h">No deadline. Start a session…</div><div class="grid-chips">${sessChips}</div>
      <div class="ask-h" style="margin-top:16px">…or pick a deadline</div><div class="grid-chips">${opts}</div></div>` };
  }

  function betBox(e, i, whyOpen) {
    if (!e.ready) {
      const need = { category: 'a category', estimate: 'an estimate', deadline: 'a deadline or session', future: 'a deadline in the future' };
      return `<div class="betbox pending">I'll place my bet once I have ${e.missing.map((m) => need[m]).join(', ')}.</div>`;
    }
    const b = e.bet, x = b.basis;
    const why = whyOpen ? `<div class="whytext">
      Based on <b>${esc(T.label(x.nodePath))}</b>: ${x.n ? `${x.n} past bets, ${pct(x.winRate)} won` : 'no history yet, so I use its parent'} · difficulty ${Math.round(x.rating)} vs your ${Math.round(b.rUser)}.<br>
      You usually take ×${x.overrun.toFixed(2)} your estimate, so this needs ~${D.fmtDur(e.estimateMin * x.overrun)} of ${D.fmtDur(x.available)} free
      (${D.fmtDur(x.raw)} window${x.load ? `, minus ${D.fmtDur(x.load)} for ${x.competing.map(esc).join(', ')} running in parallel` : ''}).
      Time pressure ${x.adj >= 0 ? '+' : ''}${Math.round(x.adj)}.</div>` : '';
    return `<div class="betbox ${b.p < 0.5 ? 'against' : 'for'}">
      <div class="pct">${pct(b.p)}</div>
      <div class="verdict">${esc(DY.elo.verdict(b.p).replace(/^\d+%\.\s*/, ''))}</div>
      <div class="stakes">win <b class="win">${signed(b.win)}</b> · lose <b class="loss">${signed(-b.lose)}</b> ·
        <button type="button" class="link" data-act="why" data-i="${i}">${whyOpen ? 'hide' : 'why?'}</button></div>${why}</div>`;
  }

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
        ${betBox(e, i, ui.why[i])}
        <div class="actions"><button type="button" class="btn filled" data-act="place" data-i="${i}" ${e.ready ? '' : 'disabled'}>Take the bet</button></div>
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
    'I finish the post today and I will write a paragraph in 25 minutes',
    'Fix login bug tomorrow 5pm ~2h #work/coding',
    'call mom by fri; laundry 1h tonight',
  ];

  function betsView(state, now) {
    const open = state.tasks.filter((t) => t.status === 'open')
      .map((t) => ({ t, end: DY.session.taskEnd(state, t) })).sort((a, b) => a.end - b.end);
    if (!open.length) {
      return `<div class="empty"><p><b>No open bets.</b><br>Type what you'll get done below and I'll bet on whether you actually will.</p>
        ${state.tree.children.length ? '' : '<button type="button" class="btn" data-act="wizard">Set up categories</button>'}
        <div class="examples">${EXAMPLES.map((x) => `<button type="button" class="example" data-act="example">${esc(x)}</button>`).join('')}</div></div>`;
    }
    return `<h2>Open bets · ${open.length}</h2>` + open.map(({ t, end }) => {
      const total = end - t.createdAt, left = end - now;
      const urgent = left < total * 0.1;
      const running = !!t.timer.since;
      const canCancel = now - t.createdAt < 5 * 60000;
      return `<article class="card ${urgent ? 'urgent' : ''}" data-id="${t.id}">
        <div class="row"><span class="title">${esc(t.title)}</span><span class="p-badge ${t.bet.p < 0.5 ? 'against' : 'for'}" title="My odds when you took the bet">${pct(t.bet.p)}</span></div>
        <div class="meta"><button type="button" class="link" data-act="recat" data-id="${t.id}">${esc(T.label(t.path))}</button> · est ${D.fmtDur(t.estimateMin)}
          · ${t.deadline ? 'due ' + esc(D.fmtWhen(t.deadline, now)) : 'this session'}</div>
        <div class="bar"><i data-bar data-start="${t.createdAt}" data-end="${end}" style="width:${Math.min(100, Math.max(0, (now - t.createdAt) / total * 100)).toFixed(1)}%"></i></div>
        <div class="row"><span class="meta" data-left data-end="${end}">${D.fmtLeft(left)} left</span>
          <button type="button" class="btn timer ${running ? 'running' : ''}" data-act="timer" data-id="${t.id}" aria-label="${running ? 'Pause' : 'Start'} timer">${ic(running ? 'pause' : 'play_arrow')}<span data-timer="${t.id}">${D.clock(DY.elo.spentMin(t, now) * 60000)}</span></button></div>
        <div class="actions"><button type="button" class="btn text" data-act="giveup" data-id="${t.id}">Give up</button>
          <button type="button" class="btn filled" data-act="done" data-id="${t.id}">${ic('check')}Done</button></div>
        ${canCancel ? `<button type="button" class="link" data-act="cancel" data-id="${t.id}">Cancel bet (first 5 min only)</button>` : ''}
      </article>`;
    }).join('');
  }

  function historyView(state, now) {
    const done = state.tasks.filter((t) => t.status === 'won' || t.status === 'lost').sort((a, b) => b.resolvedAt - a.resolvedAt);
    const w = done.filter((t) => t.status === 'won').length;
    const right = done.filter((t) => (t.bet.p >= 0.5) === (t.status === 'won')).length;
    const peak = Math.max(...state.user.history.map((h) => h.elo));
    const stats = `<div class="stats">
      <div class="stat"><b>${w}–${done.length - w}</b><span>your record</span></div>
      <div class="stat"><b>${done.length ? pct(right / done.length) : '–'}</b><span>my calls right</span></div>
      <div class="stat"><b>${Math.round(peak)}</b><span>peak Elo</span></div></div>`;
    if (!done.length) return stats + `<div class="empty">Resolved bets show up here.</div>`;
    return stats + `<h2>History</h2>` + done.map((t) => `<article class="card">
      <div class="row"><span class="title">${esc(t.title)}</span><span class="${t.status === 'won' ? 'win' : 'loss'}">${signed(t.eloDelta)}</span></div>
      <div class="meta">${t.status === 'won' ? 'Done' : t.reason === 'expired' ? 'Expired' : 'Gave up'} · I gave you ${pct(t.bet.p)} · ${esc(T.label(t.path))}
        ${t.actualMin ? ` · took ${D.fmtDur(t.actualMin)} of ${D.fmtDur(t.estimateMin)}` : ''} · ${esc(D.fmtWhen(t.resolvedAt, now))}</div></article>`).join('');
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
        <button type="button" class="btn text danger" data-act="reset">Reset</button></div>`;
  }

  DY.ui = { esc, field, pathHTML, pathAttr, readPath, pct, signed, sparkline, backdrop, sheet, betsView, historyView, treeView };
})(window.DY);
