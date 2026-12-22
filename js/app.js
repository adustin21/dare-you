/* Wiring: state, events, dialogs, ticking. */
(function (DY) {
  const $ = (s) => document.querySelector(s);
  const D = DY.dates, T = DY.tree, U = DY.ui, K = DY.tasks;
  const MIN = 60000;

  let state = DY.store.load();
  const ui = {
    text: '', analysis: null, eff: [], seq: 0,
    ignored: new Set(), splits: {}, ov: {}, estOpen: {}, dlOpen: {}, why: {},
    tab: 'bets', closed: new Set(),
  };

  const el = {
    elo: $('#elo'), spark: $('#spark'), pill: $('#session-pill'), input: $('#input'), backdrop: $('#backdrop'),
    sheet: $('#sheet'), dock: $('#dock'), clear: $('#clear'), dlg: $('#dlg'), toast: $('#toast'),
    views: { bets: $('#view-bets'), history: $('#view-history'), tree: $('#view-tree') }, side: $('#side-tree'),
  };

  function save() { DY.store.save(state); }
  function commit() { save(); renderAll(); }

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, ms) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms || 2600);
  }

  // ---------- composer ----------
  async function reanalyze(remap) {
    const seq = ++ui.seq;
    const text = ui.text;
    const sig = (d) => d.start + '|' + (d.raw.trim().split(/\s+/)[0] || '').toLowerCase();
    const prevStarts = remap !== false && ui.analysis ? ui.analysis.drafts.map(sig) : null;
    const res = text.trim() ? await DY.analyze(text, state, { ignored: ui.ignored, splitOverrides: ui.splits }) : null;
    if (seq !== ui.seq) return; // a newer keystroke won
    if (prevStarts) {
      // per-card choices follow their clause (start offset + first word) while the user keeps typing
      const move = (obj) => {
        const out = {};
        (res ? res.drafts : []).forEach((d, j) => { const old = prevStarts.indexOf(sig(d)); if (old >= 0 && obj[old] != null) out[j] = obj[old]; });
        return out;
      };
      ui.ov = move(ui.ov); ui.estOpen = move(ui.estOpen); ui.dlOpen = move(ui.dlOpen); ui.why = move(ui.why);
    }
    ui.analysis = res;
    computeCards();
    renderComposer();
  }

  function computeCards() {
    const now = new Date();
    const a = ui.analysis;
    ui.eff = a ? a.drafts.map((d, i) => DY.finalize(d, ui.ov[i], state, now)) : [];
    const open = K.others(state, now.getTime());
    ui.eff.forEach((e, i) => {
      e.bet = null;
      if (!e.ready) return;
      // parallel: the other ready drafts in this batch compete for the same time
      const batch = ui.eff.filter((x, j) => j !== i && x.ready).map((x) => ({ title: x.title, path: x.path, estimateMin: x.estimateMin, end: x.end }));
      e.bet = DY.elo.computeBet(state, { title: e.title, path: e.path, estimateMin: e.estimateMin, end: e.end }, now.getTime(), open.concat(batch));
      const text = (ui.ov[i] || {}).steps;
      const specs = text ? DY.parseSteps(text, state, now) : [];
      e.steps = specs.length ? K.priceSteps(state, { path: e.path, bet: { weight: 1 } }, specs, now.getTime(), e.end) : null;
      if (e.steps && e.steps.some((s) => !s.bet)) { e.ready = false; e.missing.push('future'); }
    });
  }

  function renderComposer() {
    el.backdrop.innerHTML = U.backdrop(ui.text, ui.analysis);
    el.backdrop.scrollTop = el.input.scrollTop;
    el.clear.hidden = !ui.text;
    autogrow();   // the clear button narrows the field, so measure after toggling it
    const html = U.sheet(state, ui, new Date());
    el.sheet.hidden = !html;
    if (html) {
      const top = el.sheet.scrollTop;
      el.sheet.innerHTML = html;
      el.sheet.scrollTop = top;
    }
    requestAnimationFrame(fitDock);
  }

  function autogrow() {
    el.input.style.height = 'auto';
    el.input.style.height = el.input.scrollHeight + 'px';
  }

  function setText(text, keepChoices) {
    ui.text = text;
    el.input.value = text;
    if (!keepChoices) { ui.ov = {}; ui.splits = {}; ui.estOpen = {}; ui.dlOpen = {}; ui.why = {}; }
    if (!text) ui.ignored = new Set();
    autogrow();
    reanalyze();
  }

  /** Remove placed/dismissed drafts from the input, keeping the others' choices. */
  function removeDrafts(indices) {
    const drafts = ui.analysis.drafts;
    const keep = drafts.map((_, i) => i).filter((i) => !indices.includes(i));
    if (!keep.length) return setText('');
    let text = ui.text;
    for (const i of indices.slice().sort((a, b) => b - a)) text = text.slice(0, drafts[i].start) + text.slice(drafts[i].end);
    text = text.replace(/(?:[\s,;]*\b(?:and then|and|also|plus)\b[\s,;]*){2,}/gi, ' and ')
      .replace(/^[\s,;.]*(?:\b(?:and then|and|also|plus)\b)?[\s,;.]*/i, '')
      .replace(/[\s,;]*(?:\b(?:and then|and|also|plus)\b)?[\s,;]*$/i, '')
      .replace(/\n{2,}/g, '\n');
    const ov = {};
    keep.forEach((oldI, newI) => { if (ui.ov[oldI]) ov[newI] = ui.ov[oldI]; });
    setText(text, false);
    ui.ov = ov;
    reanalyze(false);
  }

  function placeOne(i, now) {
    const e = ui.eff[i];
    if (!e || !e.ready) return null;
    const path = T.canonical(state.tree, e.path);
    T.ensurePath(state.tree, path);
    const learned = DY.cat.learn(state, e.title, path);
    const sess = e.deadline ? null : DY.session.active(state, now) || DY.session.start(state, e.newSessionMin, now);
    const t = K.create(state, {
      raw: e.raw.trim(), title: e.title, path, estimateMin: e.estimateMin || null,
      deadline: e.deadline ? e.deadline.getTime() : null, sessionId: sess ? sess.id : null,
      learned: learned.map(({ id, t: tok, label }) => ({ id, t: tok, label })), bet: e.bet,
    }, now);
    if (e.steps) K.split(state, t, DY.parseSteps(ui.ov[i].steps, state, new Date(now)), now);
    return { e, learned, path };
  }

  /** Read the sentence again first: "in 25 minutes" and sessions count from this moment, not from when you typed. */
  async function place(indices) {
    const shown = ui.eff.map((e) => e.end);
    await reanalyze();
    if (ui.eff.length !== shown.length) return;
    const moved = indices.some((i) => !ui.eff[i].ready || Math.abs(ui.eff[i].end - shown[i]) > 60 * MIN);
    if (moved) return toast('The deadline passed while you were deciding. Check the new one.', 4000);
    const now = Date.now();
    const placed = indices.map((i) => placeOne(i, now)).filter(Boolean);
    if (!placed.length) return;
    save();
    const learned = placed.flatMap((x) => x.learned.filter((r) => r.fresh).reverse().slice(0, 2).map((r) => `“${r.label}” → ${r.name}`));
    const msg = placed.length === 1
      ? `Bet placed: ${U.pct(placed[0].e.bet.p)} on "${placed[0].e.title}".`
      : `${placed.length} bets placed.`;
    toast(msg + (learned.length ? ` Learned ${learned.slice(0, 2).join(', ')}.` : ''), 3500);
    removeDrafts(indices.filter((i) => placed.some((x) => x.e === ui.eff[i])));
    setTab('bets');
    renderAll();
  }

  function ov(i) { return ui.ov[i] || (ui.ov[i] = {}); }
  function refreshCards() { computeCards(); renderComposer(); }

  // ---------- dialogs ----------
  // One dialog at a time. dismissFn runs when the user closes it without choosing (Esc, backdrop, ✕).
  let dismissFn = null;
  // basic: small centred dialog; otherwise a bottom sheet.
  function dialog(html, onAct, onInput, onDismiss, basic) {
    dismissFn = onDismiss || null;
    el.dlg.className = basic ? '' : 'sheet-dlg';
    el.dlg.innerHTML = `<div class="dlg">${html}</div>`;
    el.dlg.onclick = (ev) => {
      if (ev.target === el.dlg) return dismiss();
      const b = ev.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'close') return dismiss();
      onAct && onAct(b.dataset.act, b);
    };
    el.dlg.oninput = onInput || null;
    el.dlg.onsubmit = (ev) => { ev.preventDefault(); onAct && onAct('submit', ev.target); };
    if (!el.dlg.open) el.dlg.showModal();
  }
  function closeDialog() { dismissFn = null; if (el.dlg.open) el.dlg.close(); el.dlg.innerHTML = ''; }
  function dismiss() { const f = dismissFn; closeDialog(); if (f) f(); }
  el.dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); dismiss(); });

  const head = (title) => `<div class="dlg-h"><span>${U.esc(title)}</span><button type="button" class="icon-btn" data-act="close" aria-label="Close">${DY.icon('close')}</button></div>`;
  const plainHead = (title) => `<div class="dlg-h">${U.esc(title)}</div>`;

  function askChoice(title, options, note) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; closeDialog(); resolve(v); };
      dialog(head(title) + (note ? `<div class="muted">${U.esc(note)}</div>` : '') +
        `<div class="grid-chips">${options.map((o, i) => `<button type="button" class="chip ${o.primary ? 'on' : ''}" data-act="opt" data-i="${i}">${U.esc(o.label)}</button>`).join('')}</div>`,
        (act, b) => { if (act === 'opt') finish(options[+b.dataset.i].value); }, null, () => finish(null));
    });
  }

  function askText(title, value, example, label) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; closeDialog(); resolve(v); };
      dialog(plainHead(title) + `<form class="stack">${U.field(label || 'Name', 'name="v" enterkeyhint="done"', value, example)}
        <div class="dlg-actions"><button type="button" class="btn text" data-act="close">Cancel</button><button class="btn text">OK</button></div></form>`,
        (act, f) => { if (act === 'submit') finish(f.v.value.trim() || null); }, null, () => finish(null), true);
      setTimeout(() => { const i = el.dlg.querySelector('input'); i.focus(); i.select(); }, 30);
    });
  }

  /** title: the question; body: what will happen. */
  function askConfirm(title, okLabel, body) {
    return new Promise((resolve) => {
      const finish = (v) => { closeDialog(); resolve(v); };
      dialog(plainHead(title) + (body ? `<div class="muted">${U.esc(body)}</div>` : '') +
        `<div class="dlg-actions"><button type="button" class="btn text" data-act="close">Cancel</button>
          <button type="button" class="btn text" data-act="ok">${U.esc(okLabel)}</button></div>`,
        (act) => { if (act === 'ok') finish(true); }, null, () => resolve(false), true);
    });
  }

  function parseDur(s) {
    if (!s) return null;
    if (/^\d+$/.test(s.trim())) return +s;
    return DY.parser.durMin(s);
  }

  /**
   * Category picker: browse, search, or type a new path of any depth ("studies / df posts / intro").
   * suggestion: path offered as an editable starting point. Resolves to a path or null.
   */
  function pickCategory(title, suggestion) {
    return new Promise((resolve) => {
      let level = [], q = '', done = false;
      const finish = (v) => { if (done) return; done = true; closeDialog(); resolve(v); };
      const pickRow = (p, html) => `<div class="prow"><button type="button" class="pick" data-act="pick" data-path="${U.pathAttr(p)}">${html}</button></div>`;

      /** Paths the typed text could create, nearest existing parent first. */
      const creatable = () => {
        const segs = DY.phrase.splitPath(q);
        if (!segs.length) return [];
        const out = [level.concat(segs)];
        if (!level.length && segs.length > 1) out.unshift(DY.parser.resolveCategory(segs, state.tree).path || segs);
        const seen = new Set();
        return out.map((p) => T.canonical(state.tree, p)).filter((p) => !T.find(state.tree, p) && !seen.has(T.key(p)) && seen.add(T.key(p)));
      };

      const body = () => {
        if (q.trim()) {
          const found = DY.cat.matchPaths(state.tree, q).map((p) => pickRow(p, U.esc(T.label(p))));
          const create = creatable().map((p) => pickRow(p, U.pathHTML(p, T.chain(state.tree, p).length - 1)));
          return (/[\/>›]/.test(q) ? create.concat(found) : found.concat(create)).join('');   // a typed path means "make this"
        }
        const node = T.find(state.tree, level) || state.tree;
        const crumbs = ['<button type="button" class="btn text" data-act="crumb" data-n="0">All</button>'].concat(level.map((s, i) =>
          `${DY.icon('chevron_right')}<button type="button" class="btn text" data-act="crumb" data-n="${i + 1}">${U.esc(s)}</button>`)).join(' ');
        const here = level.length ? level[level.length - 1] : null;
        return (suggestion && !level.length ? `<div class="prow"><button type="button" class="pick" data-act="edit">Edit “${U.esc(suggestion.join(' / '))}”</button></div>` : '') +
          `<div class="crumbs">${crumbs}</div>` +
          (here ? pickRow(level, `Use <b>${U.esc(here)}</b>`) : '') +
          node.children.map((c) => {
            const p = level.concat(c.name);
            return `<div class="prow"><button type="button" class="pick" data-act="pick" data-path="${U.pathAttr(p)}">${U.esc(c.name)} <small>${c.n ? c.n + ' bets' : ''}</small></button>
              <button type="button" class="drill" data-act="drill" data-path="${U.pathAttr(p)}" data-empty="${c.children.length ? '' : '1'}" aria-label="${c.children.length ? 'Open' : 'Add inside'} ${U.esc(c.name)}">${DY.icon(c.children.length ? 'chevron_right' : 'add')}</button></div>`;
          }).join('') +
          `<div class="muted hint">Type above to add ${here ? 'inside ' + U.esc(here) : 'a new one'}. Use / for deeper levels.</div>`;
      };
      const input = () => el.dlg.querySelector('#cat-q');
      const render = () => {
        el.dlg.querySelector('.dlg-body').innerHTML = body();
        input().placeholder = level.length ? `Inside ${level[level.length - 1]}` : 'studies / df posts';
      };
      const setQuery = (v) => { q = v; input().value = v; render(); };

      dialog(head(title || 'Choose category') +
        `<form>${U.field('Find or create', 'id="cat-q" autocapitalize="off" enterkeyhint="done"', '', ' ')}</form><div class="dlg-body"></div>`,
        (act, b) => {
          if (act === 'pick') finish(U.readPath(b.dataset.path));
          else if (act === 'drill') { level = U.readPath(b.dataset.path); setQuery(''); if (b.dataset.empty) input().focus(); }
          else if (act === 'crumb') { level = level.slice(0, +b.dataset.n); setQuery(''); }
          else if (act === 'edit') { setQuery(suggestion.join(' / ')); input().focus(); }
          else if (act === 'submit' && q.trim()) {
            const first = el.dlg.querySelector('.dlg-body [data-act=pick]');   // Enter takes the first row shown
            if (first) finish(U.readPath(first.dataset.path));
          }
        },
        (ev) => { if (ev.target.id === 'cat-q') { q = ev.target.value; render(); } },
        () => finish(null));
      render();
      if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => input() && input().focus(), 30);
    });
  }

  // ---------- setup wizard ----------
  const AREAS = ['Work', 'Studies', 'Home', 'Health', 'Family', 'Money', 'Creative', 'Side project'];
  const byComma = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

  function wizard() {
    const areas = new Set(state.tree.children.map((c) => c.name));
    const picks = [...new Set([...areas, ...AREAS])];
    const detail = {};       // area -> { subs, words }
    const skip = () => { state.onboarded = true; commit(); };

    const stepAreas = () => {
      dialog(head('What do you bet on?') +
        `<div class="muted">Pick the big areas of your life. Two or three is plenty, you can change everything later.</div>
        <div class="dlg-body"><div class="grid-chips">${picks.map((a) => `<button type="button" class="chip ${areas.has(a) ? 'on' : ''}" data-act="area" data-v="${U.esc(a)}" aria-pressed="${areas.has(a)}">${U.esc(a)}</button>`).join('')}</div>
        <form>${U.field('Add your own', 'name="v" enterkeyhint="done"', '', 'Music, Volunteering')}</form></div>
        <div class="actions"><button type="button" class="btn text" data-act="close">Skip</button>
          <button type="button" class="btn filled" data-act="next">Next</button></div>`,
        (act, b) => {
          const typed = el.dlg.querySelector('input').value;
          const absorb = () => byComma(typed).map(DY.phrase.pretty).forEach((a) => { if (T.norm(a)) { areas.add(a); if (!picks.includes(a)) picks.push(a); } });
          if (act === 'area') { const v = b.dataset.v; areas.has(v) ? areas.delete(v) : areas.add(v); b.classList.toggle('on'); b.setAttribute('aria-pressed', areas.has(v)); }
          else if (act === 'submit') { absorb(); stepAreas(); }
          else if (act === 'next') { absorb(); if (areas.size) stepDetails(); else toast('Pick at least one area, or skip.'); }
        }, null, skip);
    };

    const remember = () => el.dlg.querySelectorAll('[data-area]').forEach((n) => {
      (detail[n.dataset.area] = detail[n.dataset.area] || {})[n.dataset.field] = n.value;
    });

    const stepDetails = () => {
      dialog(head('What goes inside?') +
        `<div class="muted">All optional. Commas separate, / goes deeper. “Also known as” is how you refer to it in a sentence.</div>
        <div class="dlg-body">${[...areas].map((a) => `<div class="ask"><div class="ask-h">${U.esc(a)}</div>
          ${U.field('Subcategories', `data-area="${U.esc(a)}" data-field="subs"`, (detail[a] || {}).subs, 'DF posts / Drafts, Thesis')}
          ${U.field('Also known as', `data-area="${U.esc(a)}" data-field="words"`, (detail[a] || {}).words, 'DC, uni')}</div>`).join('')}</div>
        <div class="actions"><button type="button" class="btn text" data-act="back">Back</button>
          <button type="button" class="btn filled" data-act="finish">Done</button></div>`,
        (act) => {
          remember();
          if (act === 'back') return stepAreas();
          if (act !== 'finish') return;
          for (const a of areas) {
            const d = detail[a] || {};
            T.ensurePath(state.tree, [a]);
            byComma(d.subs).forEach((x) => T.ensurePath(state.tree, [a, ...DY.phrase.splitPath(x)]));
            DY.cat.addTags(state, [a], byComma(d.words));
          }
          state.onboarded = true;
          closeDialog();
          commit();
          reanalyze();
          toast('All set. Now tell me what you\'ll get done.');
          el.input.focus();
        }, null, skip);
    };
    stepAreas();
  }

  // ---------- sheet actions ----------
  async function onSheetAct(act, b) {
    const i = b.dataset.i != null ? +b.dataset.i : null;
    const now = new Date();
    switch (act) {
      case 'tok': {
        const k = b.dataset.key;
        ui.ignored.has(k) ? ui.ignored.delete(k) : ui.ignored.add(k);
        return reanalyze();
      }
      case 'split': {
        const at = +b.dataset.at;
        const s = ui.analysis.splits.find((x) => x.at === at);
        ui.splits[at] = !s.active;
        ui.ov = {};
        return reanalyze();
      }
      case 'set-cat': ov(i).path = U.readPath(b.dataset.path); return refreshCards();
      case 'pick-cat': {
        const top = ui.eff[i].path || (ui.eff[i].suggestions[0] || {}).path;
        const p = await pickCategory(null, top);
        if (p) { ov(i).path = p; refreshCards(); }
        return;
      }
      case 'toggle-est': ui.estOpen[i] = !ui.estOpen[i]; return renderComposer();
      case 'set-est': ov(i).estimateMin = +b.dataset.min; ui.estOpen[i] = false; return refreshCards();
      case 'custom-est': {
        const v = parseDur(await askText('How long will it take?', '', '40m, 1.5h, 90', 'Duration'));
        if (v) { ov(i).estimateMin = v; ui.estOpen[i] = false; refreshCards(); }
        return;
      }
      case 'toggle-dl': ui.dlOpen[i] = !ui.dlOpen[i]; return renderComposer();
      case 'set-dl': {
        let dl = null;
        ov(i).sessionMin = null;
        if (b.dataset.in) dl = { in: +b.dataset.in };
        else if (b.dataset.eod) dl = D.at(D.addDays(now, +b.dataset.eod), 23, 59).getTime();
        ov(i).deadline = dl;
        ui.dlOpen[i] = false;
        return refreshCards();
      }
      case 'set-session': {     // one session for every card that has no deadline yet
        ui.eff.forEach((e, j) => { if (!e.deadline) { ov(j).sessionMin = +b.dataset.min; ui.dlOpen[j] = false; } });
        return refreshCards();
      }
      case 'split-draft': {
        const e = ui.eff[i];
        const text = await askSteps({ title: e.title, path: e.path, estimateMin: e.estimateMin, bet: { weight: 1 } }, () => e.end, (ov(i).steps || ''), 'Use these steps', true);
        if (text != null) { ov(i).steps = text; refreshCards(); }
        return;
      }
      case 'why': ui.why[i] = !ui.why[i]; return renderComposer();
      case 'place': return place([i]);
      case 'place-all': return place(ui.eff.map((e, j) => (e.ready ? j : -1)).filter((j) => j >= 0));
      case 'dismiss': return removeDrafts([i]);
    }
  }

  // ---------- bet actions ----------
  const task = (id) => state.tasks.find((t) => t.id === id);

  function lose(t, reason) {
    const now = Date.now();
    return DY.elo.resolve(state, t, 0, K.total(t, now) || null, now, reason);
  }

  async function finish(t) {
    const now = Date.now();
    const openSteps = K.steps(state, t.id).filter((s) => s.status === 'open' && !K.isDue(state, s, now));
    if (openSteps.length && !(await askConfirm('Finish everything?', 'All done',
      `${openSteps.length} open step${openSteps.length > 1 ? 's' : ''} of “${t.title}” will count as done too.`))) return;
    let actual = K.total(t, now);
    if (actual < 1) actual = null;
    if (actual == null && t.estimateMin) {       // no estimate, no question
      const opts = [0.5, 1, 1.5, 2].map((f) => Math.max(5, Math.round(t.estimateMin * f / 5) * 5))
        .filter((v, k, a) => a.indexOf(v) === k).map((v) => ({ label: D.fmtDur(v), value: v }));
      opts.push({ label: 'Custom…', value: 'custom' }, { label: 'Skip', value: 'skip' });
      let v = await askChoice('Nice. How long did it take?', opts, `You estimated ${D.fmtDur(t.estimateMin)}. This teaches me your real pace.`);
      if (v === null) return;
      if (v === 'custom') v = parseDur(await askText('How long did it take?', '', '40m, 1.5h', 'Duration'));
      actual = typeof v === 'number' ? v : null;
    }
    if (t.status !== 'open') return;
    const winSteps = (p) => K.steps(state, p.id).forEach((s) => {
      winSteps(s);
      if (s.status === 'open' && !K.isDue(state, s, now)) { const m = K.total(s, now); extra += DY.elo.resolve(state, s, 1, m >= 1 ? m : null, now, 'done'); }
    });
    let extra = 0;
    winSteps(t);
    const delta = DY.elo.resolve(state, t, 1, actual, now, 'done') + extra;
    toast(`${t.bonus ? 'Good planning: +25%.' : t.bet.p < 0.5 ? `You beat my ${U.pct(t.bet.p)} bet.` : 'As I expected.'} ${U.signed(delta)} Elo.`);
    commit();
    const parent = K.byId(state, t.parentId);
    if (!parent || parent.status !== 'open' || K.isDue(state, parent, now)) return;
    const g = K.progress(state, parent);
    if (g.done === g.total && await askConfirm(`Is “${parent.title}” done too?`, 'Yes, done', 'That was its last step.')) return finish(parent);
  }

  // ---------- replanning ----------
  const whenChips = (sel, session) => [['in 30m', 'in:30'], ['in 1h', 'in:60'], ['in 2h', 'in:120'], ['today', 'eod:0'], ['tomorrow', 'eod:1'], ['in a week', 'eod:7']]
    .concat(session ? [['this session', 'session']] : [])
    .map(([l, v]) => `<button type="button" class="chip ${sel === v ? 'on' : ''}" data-act="when" data-v="${v}" aria-pressed="${sel === v}">${l}</button>`).join('');
  /** Resolve a picked or typed deadline at this moment. */
  function whenEnd(sel, text, now) {
    if (text) return DY.parseWhen(text, state, new Date(now));
    if (!sel) return null;
    if (sel === 'session') return DY.session.activeEnd(state, now);
    const [kind, n] = sel.split(':');
    return kind === 'in' ? now + n * MIN : D.at(D.addDays(new Date(now), +n), 23, 59).getTime();
  }

  /** mode: extend (before the deadline) | continue (time is up) | repeat (already lost). */
  function replan(t, mode) {
    const g = K.progress(state, t);
    const known = Math.max(t.base ? t.base.progress : 0, g.total ? g.done / g.total : 0);
    let prog = Math.min(0.75, Math.floor(known * 4) / 4), sel = null, typed = '';
    const cost = mode === 'extend' ? K.extendCost(t) : mode === 'continue' ? DY.elo.lossOf(t.bet) : 0;
    const why = { extend: `Moving the deadline now costs ${Math.round(cost)} Elo, half of losing.`, continue: `This attempt is lost: −${Math.round(cost)} Elo. Then a new bet starts.`, repeat: 'A new bet on the same task. Your tracked time carries over.' }[mode];
    const allowSession = mode !== 'extend' && !!DY.session.active(state);
    const draw = () => {
      const now = Date.now(), end = whenEnd(sel, typed, now), old = DY.session.taskEnd(state, t);
      const bad = !end ? (typed ? "I can't read that deadline." : 'Pick a deadline to see my odds.') : end <= now ? 'That time has passed.' : mode === 'extend' && end <= old ? `It's already due ${D.fmtWhen(old, new Date(now))}. Pick something later.` : '';
      el.dlg.querySelector('.rp-prog').innerHTML = [0, 0.25, 0.5, 0.75].map((v) => `<button type="button" class="chip ${prog === v ? 'on' : ''}" data-act="prog" data-v="${v}" aria-pressed="${prog === v}">${v ? U.pct(v) : 'Nothing yet'}</button>`).join('');
      el.dlg.querySelector('.rp-when').innerHTML = whenChips(typed ? null : sel, allowSession);
      el.dlg.querySelector('.rp-odds').innerHTML = bad ? `<div class="betbox pending">${U.esc(bad)}</div>` : U.odds(K.replanBet(state, t, prog, end, now));
      el.dlg.querySelector('[data-act=ok]').disabled = !!bad;
    };
    dialog(head(mode === 'extend' ? 'Extend the deadline' : mode === 'continue' ? 'Continue this task' : 'Try again') +
      `<div class="muted">“${U.esc(t.title)}”. ${U.esc(why)}</div>
      <div class="dlg-body"><div><div class="ask-h">How far did you get?</div><div class="grid-chips rp-prog"></div></div>
        <div><div class="ask-h">New deadline</div><div class="grid-chips rp-when"></div>${U.field('Or type one', 'id="rp-text" autocapitalize="off"', '', 'fri 5pm, in 3 hours')}</div>
        <div class="rp-odds" aria-live="polite"></div></div>
      <div class="actions"><button type="button" class="btn text" data-act="close">Cancel</button>
        <button type="button" class="btn filled" data-act="ok">${mode === 'extend' ? `Extend for ${Math.round(cost)}` : 'Take the bet'}</button></div>`,
      (act, b) => {
        if (act === 'prog') prog = +b.dataset.v;
        else if (act === 'when') { sel = b.dataset.v; typed = ''; el.dlg.querySelector('#rp-text').value = ''; }
        else if (act === 'ok') {
          const now = Date.now(), end = whenEnd(sel, typed, now);
          try {
            if (mode === 'extend') K.extend(state, t, prog, end, now);
            else {
              if (!end || end <= now) throw new Error('Pick a deadline in the future');
              if (t.status === 'open') lose(t, 'continued');
              const sess = sel === 'session' && !typed ? DY.session.active(state, now) : null;
              K.retry(state, t, prog, end, now, sess ? sess.id : null);
            }
          } catch (err) { toast(err.message); return draw(); }
          closeDialog();
          toast(mode === 'extend' ? `Extended. −${Math.round(cost)} Elo.` : cost ? `−${Math.round(cost)} Elo. New bet placed, go.` : 'New bet placed, go.', 3500);
          setTab('bets');
          return commit();
        }
        draw();
      },
      (ev) => { if (ev.target.id === 'rp-text') { typed = ev.target.value.trim(); draw(); } });
    draw();
  }

  /**
   * One step per line. parentEnd(): deadline of a live parent, or null: then steps need their own.
   * Resolves to the text, or { text, end } when the parent is lost. optional: an empty list is fine (removes the steps).
   */
  function askSteps(parent, parentEnd, text, okLabel, optional, note) {
    return new Promise((resolve) => {
      let sel = null, typed = '', done = false;
      const needEnd = parentEnd() == null;
      const finishWith = (v) => { if (done) return; done = true; closeDialog(); resolve(v); };
      const area = () => el.dlg.querySelector('#steps');
      const priced = () => {
        const now = Date.now();
        return K.priceSteps(state, parent, DY.parseSteps(area().value, state, new Date(now)), now, parentEnd(), needEnd ? whenEnd(sel, typed, now) : null);
      };
      const draw = () => {
        const list = priced();
        if (needEnd) el.dlg.querySelector('.rp-when').innerHTML = whenChips(typed ? null : sel, false);
        el.dlg.querySelector('.rp-odds').innerHTML = list.length ? U.stepList(list, new Date()) : '';
        el.dlg.querySelector('[data-act=ok]').disabled = !(list.length ? list.every((s) => s.bet) : optional && text);
      };
      const half = parent.estimateMin ? ` ~${Math.max(5, Math.round(parent.estimateMin / 2))}m` : '';
      dialog(head('Split into steps') +
        `<div class="muted">${U.esc(note || `Steps of “${parent.title}” share an extra half stake. The main bet stays as it is.`)}</div>
        <div class="dlg-body"><label class="tf area"><textarea id="steps" rows="4" placeholder=" " spellcheck="false">${U.esc(text)}</textarea><span>One step per line, like “outline by 5pm ~30m”</span></label>
          <div class="grid-chips"><button type="button" class="chip" data-act="halves">Halves</button></div>
          ${needEnd ? `<div><div class="ask-h">Deadline for steps without one</div><div class="grid-chips rp-when"></div>${U.field('Or type one', 'id="rp-text" autocapitalize="off"', '', 'fri 5pm, in 3 hours')}</div>` : ''}
          <div class="rp-odds" aria-live="polite"></div></div>
        <div class="actions"><button type="button" class="btn text" data-act="close">Cancel</button>
          <button type="button" class="btn filled" data-act="ok">${U.esc(okLabel)}</button></div>`,
        (act, b) => {
          if (act === 'halves') area().value = [`${parent.title}, first half${half}`, `${parent.title}, second half${half}`].join('\n');
          else if (act === 'when') { sel = b.dataset.v; typed = ''; el.dlg.querySelector('#rp-text').value = ''; }
          else if (act === 'ok') return finishWith(needEnd ? { text: area().value, end: () => whenEnd(sel, typed, Date.now()) } : area().value);
          draw();
        },
        (ev) => { if (ev.target.id === 'rp-text') typed = ev.target.value.trim(); draw(); }, () => finishWith(null));
      draw();
      if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => area() && area().focus(), 30);
    });
  }

  async function splitTask(t) {
    const due = K.isDue(state, t, Date.now()), live = t.status === 'open' && !due;
    const note = live ? null : (due ? `This attempt is lost: −${Math.round(DY.elo.lossOf(t.bet))} Elo. ` : '') + `The steps of “${t.title}” share one full stake.`;
    // a due parent is priced as already lost
    const parentEnd = () => (live ? DY.session.taskEnd(state, t) : null);
    const r = await askSteps(t, parentEnd, '', 'Bet on the steps', false, note);
    if (!r) return;
    const now = Date.now();
    try {
      const specs = DY.parseSteps(live ? r : r.text, state, new Date(now)), end = live ? null : r.end();
      if (!live && specs.some((s) => !((s.end || end) > now))) throw new Error('Every step needs a deadline in the future');
      if (t.status === 'open' && !live) lose(t, 'continued');
      const made = K.split(state, t, specs, now, end);
      toast(`${made.length} step${made.length > 1 ? 's' : ''} added.`);
    } catch (err) { toast(err.message, 4000); }
    setTab('bets');
    commit();
  }

  async function onViewAct(act, b) {
    const t = b.dataset.id ? task(b.dataset.id) : null;
    const now = Date.now();
    switch (act) {
      case 'example': el.input.focus(); return setText(b.textContent.trim());
      case 'timer': {
        if (t.timer.since) { t.timer.spentMs += now - t.timer.since; t.timer.since = null; } else t.timer.since = now;
        return commit();
      }
      case 'done': return finish(t);
      case 'giveup': {
        if (!(await askConfirm('Give up this bet?', 'Give up', `“${t.title}” costs you ${Math.round(DY.elo.lossOf(t.bet))} Elo.`))) return;
        if (t.status !== 'open') return;
        const delta = lose(t, 'gave up');
        toast(`I called it. ${U.signed(delta)} Elo. You can repeat or split it from History.`, 4000);
        return commit();
      }
      case 'extend': case 'continue': case 'repeat': return replan(t, act);
      case 'split': return splitTask(t);
      case 'cancel': {
        if (now - t.createdAt > 5 * MIN) { toast('Too late to cancel. Finish it or give up.'); return renderAll(); }
        t.status = 'cancelled';
        DY.cat.unlearn(state, t.learned);
        toast('Bet cancelled.');
        return commit();
      }
      case 'recat': {
        const p = await pickCategory('Move to category');
        if (!p) return;
        const path = T.canonical(state.tree, p);
        T.ensurePath(state.tree, path);
        DY.cat.unlearn(state, t.learned);
        t.learned = DY.cat.learn(state, t.title, path).map(({ id, t: tok, label }) => ({ id, t: tok, label }));
        t.path = path;
        toast(`Moved to ${T.label(path)}. I'll remember.`);
        return commit();
      }
      case 'node-menu': return nodeMenu(U.readPath(b.dataset.path));
      case 'wizard': return wizard();
      case 'add-root': {
        const names = await askText('New category', '', 'Writing / Blog, Music');
        byComma(names).forEach((x) => T.ensurePath(state.tree, DY.phrase.splitPath(x)));
        return commit();
      }
      case 'export': {
        const blob = new Blob([DY.store.exportJSON(state)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `dareyou-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        return;
      }
      case 'import': return $('#import-file').click();
      case 'reset': {
        if (!(await askConfirm('Reset everything?', 'Reset', 'Your Elo, bets and tree will be deleted.'))) return;
        state = DY.store.fresh();
        setText('');
        commit();
        return wizard();
      }
    }
  }

  /** Category sheet: its tag cloud plus the structural actions. Resolves to the chosen action. */
  function nodeSheet(path) {
    return new Promise((resolve) => {
      const node = T.find(state.tree, path);
      const show = () => {
        const tags = DY.cat.cloud(node), max = Math.max(1, ...tags.map((x) => x.n));
        dialog(head(T.label(path)) +
          `<div class="muted">Words that point here. Tap one to forget it.</div>
          <div class="dlg-body"><div class="cloud">${tags.map((x) => `<button type="button" class="chip" data-act="untag" data-t="${U.esc(x.t)}" aria-label="Forget ${U.esc(x.label)}"
              style="font-size:${(13 + 6 * x.n / max).toFixed(1)}px">${U.esc(x.label)}${DY.icon('close')}</button>`).join('') || '<small>None yet. I learn them from your bets.</small>'}</div>
          <form class="inline">${U.field('Add words', 'name="v" enterkeyhint="done"', '', 'DC, uni')}<button class="btn">Add</button></form>
          <div class="grid-chips">${[['add', 'Add subcategory'], ['rename', 'Rename'], ['move', 'Move under…'], ['merge', 'Merge into…'], ['delete', 'Delete']]
            .map(([v, l]) => `<button type="button" class="chip" data-act="do" data-v="${v}">${l}</button>`).join('')}</div></div>`,
          (act, b) => {
            if (act === 'untag') { DY.cat.removeTag(state, path, b.dataset.t); commit(); show(); }
            else if (act === 'submit') { DY.cat.addTags(state, path, byComma(b.v.value)); commit(); show(); }
            else if (act === 'do') { closeDialog(); resolve(b.dataset.v); }
          }, null, () => { resolve(null); if (ui.analysis) reanalyze(); });
      };
      show();
    });
  }

  async function nodeMenu(path) {
    const name = path[path.length - 1];
    const act = await nodeSheet(path);
    try {
      if (act === 'add') {
        const n = await askText(`Add inside ${name}`, '', 'Intro, Drafts / Outline');
        byComma(n).forEach((x) => T.ensurePath(state.tree, path.concat(DY.phrase.splitPath(x))));
      } else if (act === 'rename') {
        const n = await askText('Rename', name);
        if (n && n !== name) T.rename(state, path, n);
      } else if (act === 'move') {
        const target = await pickCategory(`Move ${name} under…`);
        if (target) T.relocate(state, path, T.canonical(state.tree, target).concat(name));
      } else if (act === 'merge') {
        const target = await pickCategory(`Merge ${name} into…`);
        if (target && T.key(target) !== T.key(path)) T.relocate(state, path, T.canonical(state.tree, target));
      } else if (act === 'delete') {
        if (await askConfirm(`Delete ${name}?`, 'Delete', 'Subcategories move up, its bets fall back to the parent.')) T.remove(state, path);
      } else return;
      commit();
    } catch (err) { toast(err.message); }
  }

  async function onSession() {
    const s = DY.session.active(state);
    if (s) {
      const n = state.tasks.filter((t) => t.status === 'open' && !t.deadline && t.sessionId === s.id).length;
      if (!(await askConfirm('End the session now?', 'End session', n ? `I'll ask you about ${n} open session bet${n > 1 ? 's' : ''}.` : ''))) return;
      DY.session.stop(state, Date.now());
      const { due } = DY.session.tick(state, Date.now());
      toast(due.length ? `Session over. How did ${due.length === 1 ? 'the bet' : `the ${due.length} bets`} go?` : 'Session over.');
      if (due.length) setTab('bets');
      commit();
      return refreshCards();
    }
    const opts = [30, 60, 90, 120, 180, 240].map((m) => ({ label: D.fmtDur(m), value: m }));
    opts.push({ label: 'Custom…', value: 'custom' });
    let v = await askChoice('Start a session', opts, 'Bets without a deadline must be done before it ends.');
    if (v === 'custom') v = parseDur(await askText('Session length', '', '45m, 2.5h', 'Duration'));
    if (!v) return;
    DY.session.start(state, v, Date.now());
    commit();
    refreshCards();
  }

  // ---------- render ----------
  function renderHeader(now) {
    el.elo.textContent = Math.round(state.user.elo);
    el.spark.innerHTML = U.sparkline(state.user.history);
    const s = DY.session.active(state, now);
    el.pill.classList.toggle('live', !!s);
    el.pill.innerHTML = s ? `${DY.icon('hourglass_top')}<span><span data-left data-end="${DY.session.endTime(s)}">${D.fmtLeft(DY.session.endTime(s) - now)}</span> left</span>` : `${DY.icon('hourglass_top')}Start session`;
  }

  function setTab(tab) {
    if (tab === 'tree' && matchMedia('(min-width: 1000px)').matches) tab = 'bets';
    ui.tab = tab;
    document.querySelectorAll('.tabs button').forEach((b) => { b.classList.toggle('on', b.dataset.tab === tab); b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
    for (const [k, v] of Object.entries(el.views)) v.hidden = k !== tab;
  }

  function renderAll() {
    const now = Date.now();
    renderHeader(now);
    el.views.bets.innerHTML = U.betsView(state, now);
    el.views.history.innerHTML = U.historyView(state, new Date(now));
    const tree = U.treeView(state, ui.closed);
    el.views.tree.innerHTML = tree;
    el.side.innerHTML = tree;
  }

  function liveTick() {
    const now = Date.now();
    if ([...document.querySelectorAll('[data-left]')].some((n) => +n.dataset.end <= now)) slowTick();
    document.querySelectorAll('[data-left]').forEach((n) => {
      const left = +n.dataset.end - now;
      n.textContent = D.fmtLeft(left) + (n.closest('#session-pill') ? '' : ' left');
    });
    document.querySelectorAll('[data-bar]').forEach((n) => {
      const s = +n.dataset.start, e = +n.dataset.end;
      n.style.width = Math.min(100, Math.max(0, (now - s) / (e - s) * 100)).toFixed(1) + '%';
    });
    document.querySelectorAll('[data-timer]').forEach((n) => {
      const t = task(n.dataset.timer);
      if (t) n.textContent = D.clock(K.total(t, now) * MIN);
    });
  }

  function slowTick() {
    const { due, lost, changed } = DY.session.tick(state, Date.now());
    if (due.length) toast(due.length === 1 ? `Time's up on “${due[0].title}”. Did you make it?` : `Time's up on ${due.length} bets. Did you make them?`, 4000);
    else if (lost.length) toast(lost.length === 1 ? `No answer on “${lost[0].title}”, so I win that one.` : `No answer on ${lost.length} bets, so I win them.`, 4000);
    if (changed) commit();
    if (ui.analysis) reanalyze();     // relative deadlines keep moving until you bet
  }

  // ---------- layout: keep the dock above the on-screen keyboard ----------
  function fitDock() {
    const vv = window.visualViewport;
    if (vv) {
      const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      el.dock.style.bottom = offset + 'px';
      document.body.classList.toggle('kbd', offset > 80);
      document.documentElement.style.setProperty('--vvh', vv.height + 'px');
    }
    document.documentElement.style.setProperty('--dock-h', el.dock.offsetHeight + 'px');
  }

  // ---------- events ----------
  let debounce;
  el.input.addEventListener('input', () => {
    ui.text = el.input.value;
    autogrow();
    el.backdrop.innerHTML = U.backdrop(ui.text, null);
    clearTimeout(debounce);
    debounce = setTimeout(reanalyze, 120);
  });
  el.input.addEventListener('scroll', () => { el.backdrop.scrollTop = el.input.scrollTop; });
  el.input.addEventListener('keydown', (ev) => {
    // Desktop: Enter takes every ready bet, Shift+Enter adds a line. Phones: Enter is a newline.
    if (ev.key === 'Enter' && !ev.shiftKey && !matchMedia('(pointer: coarse)').matches) {
      ev.preventDefault();
      clearTimeout(debounce);
      reanalyze().then(() => {
        const ready = ui.eff.map((e, j) => (e.ready ? j : -1)).filter((j) => j >= 0);
        if (ready.length) place(ready);
      });
    }
    if (ev.key === 'Escape') setText('');
  });
  el.clear.addEventListener('click', () => { setText(''); el.input.focus(); });
  el.sheet.addEventListener('click', (ev) => { const b = ev.target.closest('[data-act]'); if (b && !b.disabled) onSheetAct(b.dataset.act, b); });
  $('#main').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (b) { ev.preventDefault(); onViewAct(b.dataset.act, b); }
  });
  $('#main').addEventListener('toggle', (ev) => {
    const d = ev.target;
    if (d.dataset && d.dataset.node) d.open ? ui.closed.delete(d.dataset.node) : ui.closed.add(d.dataset.node);
  }, true);
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  el.pill.addEventListener('click', onSession);
  $('#import-file').addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    try {
      const s = DY.store.importJSON(await f.text());
      if (!(await askConfirm('Replace your data?', 'Replace', `The file has ${s.tasks.length} bets and Elo ${Math.round(s.user.elo)}.`))) return;
      state = s;
      commit();
      toast('Imported.');
    } catch (err) { toast('Import failed: ' + err.message); }
  });
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', fitDock);
    visualViewport.addEventListener('scroll', fitDock);
  }
  window.addEventListener('resize', fitDock);
  window.addEventListener('storage', (ev) => { if (ev.key === DY.store.KEY) { state = DY.store.load(); renderAll(); refreshCards(); } });
  if ('ResizeObserver' in window) new ResizeObserver(fitDock).observe(el.dock);

  $('#clear').innerHTML = DY.icon('close');
  document.querySelectorAll('.tabs button').forEach((b) => {
    const n = b.dataset.icon;
    b.insertAdjacentHTML('afterbegin', `<span class="ind">${DY.icon(n)}${DY.icon(n === 'history' ? n : n + '-fill')}</span>`);
  });
  const topBar = $('.top');
  const onScroll = () => topBar.classList.toggle('scrolled', window.scrollY > 4);
  window.addEventListener('scroll', onScroll, { passive: true });

  // ---------- boot ----------
  DY.session.tick(state, Date.now());
  save();
  setTab('bets');
  renderAll();
  renderComposer();
  setInterval(liveTick, 1000);
  setInterval(slowTick, 15000);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  if (!state.tree.children.length && !state.onboarded) wizard();
  DY.app = { get state() { return state; }, ui };
})(window.DY);
