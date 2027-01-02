/* Claude's bets: read a pasted block, show every bet with my odds and a stake slider, and take the ones you keep. */
import * as Dates from '../logic/dates.js';
import * as Stakes from '../logic/stakes.js';
import * as Suggest from '../logic/suggest.js';
import * as Tree from '../logic/tree.js';
import { pickCategory } from './category-picker.js';
import { closeDialog, dialog, head } from './dialogs.js';
import { el, toast } from './dom.js';
import { button, coins, esc, pct, side, stakes } from './html.js';
import { lockIn } from './motion.js';
import { commit, setTab } from './render.js';
import { openCountdown } from './spark-actions.js';
import { state } from './state.js';

const $d = (q) => el.dlg.querySelector(q);

// ---------- your categories, for Claude ----------
/** Copy the categories; where the clipboard is closed, show them to copy by hand. */
export async function exportCategories() {
  const text = Suggest.exportCategories(state);
  try {
    await navigator.clipboard.writeText(text);
    toast('Categories copied. Paste them to Claude.');
  } catch {
    dialog(
      head('Your categories') +
        `<div class="dlg-body sg-paste"><p class="muted">Copy this and paste it to Claude.</p>
        <textarea class="sg-text" readonly rows="8">${esc(text)}</textarea></div>`,
      {},
    );
    $d('textarea').select();
  }
}

// ---------- reading the block ----------
/** The pasted block, or the reason it can't be used. */
async function fromClipboard() {
  try {
    return await navigator.clipboard.readText();
  } catch {
    return '';
  }
}

/** Paste by hand, when the clipboard can't be read or held something else. */
function pasteBox(problem, text) {
  dialog(
    head("Claude's bets") +
      `<form class="dlg-body sg-paste">
        <p class="muted">${esc(problem || "Paste the block of bets from Claude's message.")}</p>
        <textarea class="sg-text" name="v" rows="8" placeholder='{"dareyou": "bets/1", ...}'>${esc(text)}</textarea>
        <div class="actions">${button('text', 'data-act="close"', 'Cancel')}${button('filled big', 'data-act="read"', 'Show the bets')}</div></form>`,
    {
      onAct(act) {
        if (act === 'read' || act === 'submit') tryBlock($d('textarea').value, true);
      },
    },
  );
}

function tryBlock(text, typed) {
  let block;
  try {
    block = Suggest.parse(text);
  } catch (err) {
    if (typed) {
      const p = $d('.sg-paste .muted');
      if (p) p.textContent = err.message;
      return;
    }
    return pasteBox(text.trim() ? err.message : '', /dareyou/.test(text) ? text : '');
  }
  review(block.bets);
}

/** The button on the Bets tab: read the clipboard, and ask for a paste only when that doesn't work. */
export async function openSuggestions() {
  tryBlock(await fromClipboard(), false);
}

// ---------- the list ----------
const kindLine = (r, now) => {
  const { b } = r;
  if (b.kind === 'spark') return `Spark · start within ${Dates.fmtSpan(Math.round(b.min * 60))}`;
  if (b.kind === 'abstain')
    return `Hold out · ${r.start > now ? Dates.fmtWhen(r.start, new Date(now)) + ' to ' : 'until '}${Dates.fmtWhen(r.end, new Date(now))}`;
  return `Do · by ${Dates.fmtWhen(r.end, new Date(now))}${b.estimate ? ' · ~' + Dates.fmtDur(b.estimate) : ''}`;
};

const HOW = { guessed: 'my pick', new: 'new' };
const catLine = (r) =>
  r.b.kind !== 'do'
    ? ''
    : `<button type="button" class="sg-cat" data-act="cat">${esc(r.path ? Tree.label(r.path) : 'Pick a category')}` +
      `${HOW[r.how] ? ` <small>${HOW[r.how]}</small>` : ''}</button>`;

const rowHTML = (r, i, now) => `<article class="sg-row" data-i="${i}">
    <label class="sg-take"><input type="checkbox" data-act="take" ${r.take ? 'checked' : ''}>
      <span class="tx"><span class="title">${esc(r.b.title)}</span><span class="meta">${kindLine(r, now)}</span></span></label>
    ${catLine(r)}
    ${r.b.why ? `<p class="sg-why">${esc(r.b.why)}</p>` : ''}
    <div class="sg-odds"></div>
    <div class="sg-slider"><div class="sg-stops"></div><input class="sg-stake" type="range" aria-label="Stake for ${esc(r.b.title)}"></div>
    <div class="sg-limits"><span></span><span></span></div>
  </article>`;

// ---------- the stake slider ----------
const MAX_STOPS = 10; // more stop indicators crowd the track: then only the one at its end

/**
 * M3 Expressive standard slider with stops, drawn around the native range input: --f is where the handle is (0 to 1),
 * the stops are the values you can pick, or only the end of the track when there are too many.
 */
function drawSlider(box, input, { min, max }, step) {
  const f = max > min ? (input.value - min) / (max - min) : 0,
    n = Math.round((max - min) / step),
    ks = n <= MAX_STOPS ? Array.from({ length: n + 1 }, (_, k) => k) : [n];
  box.style.setProperty('--f', f);
  box.querySelector('.sg-stops').innerHTML = ks
    .map((k) => {
      const at = n ? k / n : 0,
        where = Math.abs(at - f) < 1e-9 ? 'at' : at < f ? 'on' : '';
      return `<span class="${where}" style="--k:${at}"></span>`;
    })
    .join('');
}

/** Odds as a chance and as what a win returns for each coin, the way a bookmaker shows them. */
const oddsHTML = (r) =>
  r.bet
    ? `<span class="p-badge ${side(r.p)}">${pct(r.p)}</span><span class="sg-times">${r.times ? '×' + r.times.toFixed(2) : 'free'}</span>` +
      `<span class="sg-stakes">${stakes(r.bet)}</span>`
    : '';

function review(bets) {
  const choice = bets.map(() => ({}));
  let rows = [];
  const draw = () => {
    const now = Date.now();
    rows = Suggest.offers(state, bets, choice, now);
    const per = Stakes.tier(state).per;
    rows.forEach((r, i) => {
      const row = $d(`.sg-row[data-i="${i}"]`);
      row.classList.toggle('off', !r.take);
      row.querySelector('[data-act=take]').checked = r.take;
      row.querySelector('[data-act=take]').disabled = !!r.problem && !r.bet;
      row.querySelector('.sg-odds').innerHTML = r.problem
        ? `<span class="sg-problem">${esc(r.problem)}</span>`
        : oddsHTML(r);
      const box = row.querySelector('.sg-slider'),
        slider = row.querySelector('.sg-stake'),
        { range } = r;
      box.hidden = !range || range.min === range.max;
      if (range) {
        Object.assign(slider, { min: range.min, max: range.max, step: per });
        slider.value = r.bet.size;
        slider.disabled = !r.take;
        if (!box.hidden) drawSlider(box, slider, range, per);
        const [lo, hi] = row.querySelectorAll('.sg-limits span');
        lo.textContent = coins(range.min);
        hi.textContent = coins(range.max);
      }
      row.querySelector('.sg-limits').hidden = box.hidden;
    });
    const n = rows.filter((r) => r.take).length;
    const ok = $d('[data-act=ok]');
    ok.disabled = !n;
    ok.lastChild.textContent = n === 1 ? 'Take 1 bet' : `Take ${n} bets`;
  };
  const rowOf = (node) => +node.closest('.sg-row').dataset.i;
  const actions = {
    take(b) {
      choice[rowOf(b)].take = b.checked;
      draw();
    },
    // the picker uses the same dialog: come back to the list with the choices kept
    async cat(b) {
      const i = rowOf(b);
      const path = await pickCategory(bets[i].title, rows[i].path);
      if (path) choice[i].path = path;
      open();
    },
    ok: () => take(bets, choice),
  };
  const open = (now = Date.now()) => {
    const shown = Suggest.offers(state, bets, choice, now);
    dialog(
      head("Claude's bets") +
        `<div class="dlg-body sg-list">${shown.map((r, i) => rowHTML(r, i, now)).join('')}</div>
        <div class="actions">${button('text', 'data-act="close"', 'Cancel')}${button('filled big', 'data-act="ok"', '<span>Take</span>')}</div>`,
      {
        onAct: (act, b) => actions[act] && actions[act](b),
        onInput(ev) {
          if (!ev.target.matches('.sg-stake')) return;
          choice[rowOf(ev.target)].stake = +ev.target.value;
          draw();
        },
      },
    );
    draw();
  };
  open();
}

// ---------- taking them ----------
function take(bets, choice) {
  const now = Date.now();
  const { placed, skipped } = Suggest.place(state, bets, choice, now);
  closeDialog();
  commit();
  const spark = placed.some((x) => x.kind === 'spark');
  setTab(spark ? 'sparks' : 'bets');
  lockIn(placed.filter((x) => x.kind === 'do').map((x) => x.id));
  const left = skipped.length ? ` Skipped ${skipped.map((x) => `"${x.title}": ${x.problem}`).join(' ')}` : '';
  toast(`${placed.length === 1 ? '1 bet' : placed.length + ' bets'} placed.${left}`, skipped.length ? 5000 : 3000);
  if (spark) openCountdown();
}
