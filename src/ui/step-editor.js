/* Edit the steps of a draft or a task: a name and a time per step, with the odds next to them. */
import { parseSteps } from '../logic/analyze.js';
import { capital } from '../logic/phrase.js';
import * as Tasks from '../logic/tasks.js';
import { durText, parseDur, whenChips, whenEnd, whenField } from './deadline-picker.js';
import { ask, dialog, head } from './dialogs.js';
import { el, isTouch } from './dom.js';
import { coins, esc, short } from './html.js';
import { icon } from './icons.js';
import { state } from './state.js';

const $d = (s) => el.dlg.querySelector(s);
const blank = () => ({ title: '', time: '' });
const isUsed = (r) => !r.removed && (r.id || r.title.trim() || r.time.trim());

function stepField(label, name, r, disabled) {
  const value = esc(name === 'time' ? r.time : r.title);
  const hint = name === 'time' ? 'autocapitalize="off"' : 'enterkeyhint="next"';
  return (
    `<label class="tf"><input type="text" autocomplete="off" name="${name}" value="${value}" placeholder=" "` +
    ` ${disabled ? 'disabled' : ''} ${hint}><span>${label}</span></label>`
  );
}

const rowHTML = (r, i) =>
  `<div class="erow ${r.removed ? 'removed' : ''}" data-row="${i}">` +
  `${stepField(`Step ${i + 1}`, 'title', r, r.removed)}${stepField('Time', 'time', r, r.removed || r.locked)}
          <button type="button" class="icon-btn" data-act="toggle-row" data-i="${i}" aria-label="${r.removed ? 'Keep' : 'Remove'} step ${i + 1}">` +
  `${icon(r.removed ? 'undo' : 'close')}</button><div class="hint"></div></div>`;

/** The line under a row: what is wrong with it, or its odds. x: the row as read, or undefined while it is empty. */
function rowHint(r, x, bet) {
  if (r.removed) return esc(r.cost ? `Will be given up: −${coins(r.cost)} coins` : 'Will be removed');
  if (!x) return '';
  if (x.bad) return 'Write the time like 30m or 1.5h';
  if (!x.title) return 'Give this step a name';
  return (bet ? short(bet) : 'Pick a deadline below') + (r.locked ? ' · time is fixed' : '');
}

function totalText(parent, budget) {
  if (budget.max == null) return '';
  return (
    `${durText(budget.used) || '0m'} of ${durText(budget.max) || '0m'}` +
    (parent.estimateMin ? '' : ' left until the deadline') +
    (budget.over ? '. That is more than the whole task.' : '')
  );
}

function editorHTML(parent, o, had) {
  const halves = had ? '' : '<button type="button" class="chip" data-act="halves">Halves</button>';
  const deadline = o.live
    ? ''
    : `<div><div class="ask-h">Deadline for ${o.end ? 'new steps' : 'the steps'}</div>` +
      `<div class="grid-chips rp-when"></div>${whenField()}</div>`;
  const note = o.note || 'Steps share an extra half stake, the main bet stays as it is.';
  return (
    head(had ? 'Edit steps' : 'Split into steps') +
    `<div class="muted">“${esc(parent.title)}”. ${esc(note)}</div>
        <div class="dlg-body"><form class="rows"></form>
          <div class="total" aria-live="polite"></div>
          <div class="grid-chips"><button type="button" class="chip" data-act="add-row">${icon('add')}Add step</button>${halves}</div>
          ${deadline}</div>
        <div class="actions"><m3e-button class="btn text" variant="text" size="small" data-act="close">Cancel</m3e-button>
          <m3e-button class="btn filled big" variant="filled" size="medium" data-act="ok">Save steps</m3e-button></div>`
  );
}

/**
 * o.live(): deadline of a live parent; leave it out when the parent is lost, then the editor asks for one.
 * o.rows: starting rows ({ id?, title, estimateMin, locked?, cost? }).
 * o.end: deadline to use if none is picked. o.note: text on top.
 * Resolves to { rows, all, end() } or null. rows leaves out removed steps; all can be used to reopen the editor.
 */
export function stepEditor(parent, o) {
  const rows = (o.rows || []).map((r) => ({ time: durText(r.estimateMin), ...r }));
  const had = rows.length > 0;
  if (!had) rows.push(blank(), blank());
  let picked = null,
    typed = '';

  /** The chosen deadline, for a parent that has none. */
  const endAt = () => {
    if (o.live) return null;
    return whenEnd(picked, typed, Date.now()) || (picked || typed ? null : o.end || null);
  };

  const read = () =>
    rows.filter(isUsed).map((r) => {
      const min = parseDur(r.time),
        timed = !!r.time.trim();
      return {
        id: r.id,
        title: capital(r.title),
        estimateMin: timed ? min : null,
        path: r.path,
        bad: timed && !min,
        src: r,
      };
    });

  /** Everything around the inputs, so typing never loses its place. */
  const update = () => {
    const now = Date.now(),
      list = read(),
      liveEnd = o.live ? o.live() : null,
      end = endAt();
    const budget = Tasks.budget(state, parent, list, now, liveEnd || end);
    const plan = Tasks.plan(state, parent, list, now, liveEnd, end),
      priced = plan.rows,
      poor = !!parent.id && Tasks.tooMany(state, plan); // a draft leaves room for its steps
    rows.forEach((r, i) => {
      const n = $d(`[data-row="${i}"]`),
        j = list.findIndex((x) => x.src === r),
        x = list[j];
      n.classList.toggle('over', !!x && (x.bad || (budget.over && !r.locked && !!x.estimateMin)));
      n.querySelector('.hint').innerHTML = rowHint(r, x, x && priced[j].bet);
    });
    $d('.total').textContent = poor ? Tasks.NO_COINS : totalText(parent, budget);
    $d('.total').classList.toggle('loss', budget.over || poor);
    if (!o.live) $d('.rp-when').innerHTML = whenChips(typed ? null : picked, false);
    const cost = rows.reduce((s, r) => s + ((r.removed && r.cost) || 0), 0);
    const incomplete = list.some((x) => x.bad || !x.title) || priced.some((x) => !x.bet) || !(list.length || had);
    $d('[data-act=ok]').textContent = cost ? `Save for ${coins(cost)} coins` : 'Save steps';
    $d('[data-act=ok]').disabled = budget.over || poor || incomplete;
  };

  const drawRows = (focus) => {
    $d('.rows').innerHTML = rows.map(rowHTML).join('') + '<button hidden></button>'; // the button lets Enter submit
    update();
    const input = focus != null && $d(`[data-row="${focus}"] input`);
    if (input) input.focus();
  };

  const addRow = () => {
    rows.push(blank());
    drawRows(rows.length - 1);
  };
  const halves = () => {
    const time = durText(Math.floor((parent.estimateMin || 0) / 2));
    const half = (which) => ({ title: `${parent.title}, ${which} half`, time });
    rows.splice(0, rows.length, half('first'), half('second'));
    drawRows();
  };
  const toggleRow = (i) => {
    if (rows[i].id) rows[i].removed = !rows[i].removed;
    else rows.splice(i, 1);
    drawRows();
  };
  /** A pasted list becomes one row per line. */
  const onPaste = (ev) => {
    const text = ev.clipboardData.getData('text');
    if (ev.target.name !== 'title' || !/\n/.test(text.trim())) return;
    ev.preventDefault();
    const fresh = parseSteps(text, state, new Date()).map((s) => ({
      title: s.title,
      time: durText(s.estimateMin),
      path: s.path,
    }));
    const at = +ev.target.closest('[data-row]').dataset.row,
      keep = rows[at].id || rows[at].title.trim();
    rows.splice(keep ? at + 1 : at, keep ? 0 : 1, ...fresh);
    drawRows();
  };

  return ask((finish) => {
    const actions = {
      'add-row': addRow,
      submit: addRow,
      halves,
      'toggle-row': (b) => toggleRow(+b.dataset.i),
      when: (b) => {
        picked = b.dataset.v;
        typed = '';
        $d('#rp-text').value = '';
        update();
      },
      ok: () =>
        finish({
          rows: read().map(({ id, title, estimateMin, path }) => ({ id, title, estimateMin, path })),
          all: rows,
          end: endAt,
        }),
    };
    dialog(editorHTML(parent, o, had), {
      onAct: (act, b) => actions[act](b),
      onInput: (ev) => {
        const n = ev.target.closest('[data-row]');
        if (n) rows[+n.dataset.row][ev.target.name] = ev.target.value;
        else if (ev.target.id === 'rp-text') typed = ev.target.value.trim();
        update();
      },
      onDismiss: () => finish(null),
    });
    $d('.rows').addEventListener('paste', onPaste);
    drawRows(!isTouch() && !had ? 0 : null);
  });
}
