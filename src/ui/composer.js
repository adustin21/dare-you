/* The composer: what you type, the cards made from it, and placing them as bets. */
import * as Abstain from '../logic/abstain.js';
import * as Analyze from '../logic/analyze.js';
import * as Cat from '../logic/categorizer.js';
import { MIN } from '../logic/dates.js';
import * as Elo from '../logic/elo.js';
import * as Session from '../logic/session.js';
import * as Stakes from '../logic/stakes.js';
import * as Tasks from '../logic/tasks.js';
import * as Tree from '../logic/tree.js';
import { pickCategory } from './category-picker.js';
import { askDuration, endOfDay } from './deadline-picker.js';
import { el, isTouch, toast } from './dom.js';
import { chance, pct, readPath } from './html.js';
import { askStake } from './keypad.js';
import { autogrow, fitDock } from './layout.js';
import { lockIn } from './motion.js';
import { renderAll, setTab } from './render.js';
import { save, state, ui } from './state.js';
import { stepEditor } from './step-editor.js';
import { backdrop, sheet } from './view-sheet.js';

// ---------- read the text ----------
const PER_DRAFT = ['ov', 'estOpen', 'dlOpen', 'why']; // maps in ui that are keyed by draft index

/** What identifies a draft while the user keeps typing: where it starts, and its first word. */
const signature = (d) => d.start + '|' + (d.raw.trim().split(/\s+/)[0] || '').toLowerCase();

/** keepChoices: false when the caller has already moved the choices to the new drafts. */
export async function reanalyze(keepChoices = true) {
  const seq = ++ui.seq,
    text = ui.text;
  const before = keepChoices && ui.analysis ? ui.analysis.drafts.map(signature) : null;
  const res = text.trim()
    ? await Analyze.analyze(text, state, { ignored: ui.ignored, splitOverrides: ui.splits })
    : null;
  if (seq !== ui.seq) return; // a newer keystroke won
  if (before) moveChoices(before, res ? res.drafts : []);
  ui.analysis = res;
  refreshCards();
}

function moveChoices(before, drafts) {
  for (const name of PER_DRAFT) {
    const moved = {};
    drafts.forEach((d, i) => {
      const old = before.indexOf(signature(d));
      if (old >= 0 && ui[name][old] != null) moved[i] = ui[name][old];
    });
    ui[name] = moved;
  }
}

// ---------- cards ----------
/** A draft in the shape the step functions expect from a parent task. */
const draftParent = (e) => ({
  title: e.title,
  path: e.path,
  estimateMin: e.estimateMin,
  bet: { weight: 1, size: 0, stake: 0, ...e.bet },
});
const asLoad = (e) => ({ title: e.title, path: e.path, estimateMin: e.estimateMin, end: e.end });

function computeCards() {
  const date = new Date(),
    now = date.getTime();
  ui.eff = ui.analysis ? ui.analysis.drafts.map((d, i) => Analyze.finalize(d, ui.ov[i], state, date)) : [];
  const open = Tasks.others(state, now);
  let slots = Stakes.freeSlots(state),
    pledged = 0; // what the drafts above will lock
  const refuse = (e, why) => {
    e.ready = false;
    e.missing.push(why);
  };
  ui.eff.forEach((e, i) => {
    const { stake, steps: rows = [] } = ui.ov[i] || {};
    e.bet = null;
    if (!e.ready) return;
    if (slots < 1) return refuse(e, 'slot');
    if (e.abstain) {
      const spec = { habit: e.abstain.habit, start: e.start, end: e.end };
      const twin = (x) => x.ready && x.abstain && x.abstain.habit === spec.habit && x.start < e.end && x.end > e.start;
      if (Abstain.clash(state, spec) || ui.eff.slice(0, i).some(twin)) return refuse(e, 'clash');
      Object.assign(e, Abstain.offer(state, { ...spec, stake, pledged }));
      if (!e.bet) return refuse(e, 'coins');
      e.priced = (x) => Abstain.offer(state, { ...spec, stake: x, pledged: e.pledged }).bet;
      e.pledged = pledged;
      pledged += e.bet.size;
      slots--;
      return;
    }
    // parallel: the other ready drafts in this batch compete for the same time
    const batch = ui.eff.filter((x, j) => j !== i && x.ready && !x.abstain).map(asLoad);
    const odds = Elo.computeBet(state, asLoad(e), now, open.concat(batch)),
      spread = rows.length ? Tasks.WITH_STEPS : 1;
    e.habit = Tasks.isHabit(state, e.title, now);
    e.range = Stakes.limits(state, odds.p, { pledged, spread, habit: e.habit });
    if (!e.range) return refuse(e, 'coins');
    e.priced = (x) => ({ ...odds, ...Stakes.price(state, odds.p, x, e.range.house) });
    e.bet = e.priced(Stakes.pick(e.range, stake));
    const parent = draftParent(e);
    e.steps = rows.length ? Tasks.plan(state, parent, rows, now, e.end).rows : null;
    if (e.steps && Tasks.budget(state, parent, rows, now, e.end).over) return refuse(e, 'steps');
    pledged += e.bet.size * spread;
    slots--;
  });
}

export function renderComposer() {
  el.backdrop.innerHTML = backdrop(ui.text, ui.analysis);
  el.backdrop.scrollTop = el.input.scrollTop;
  el.clear.hidden = !ui.text;
  autogrow(); // the clear button narrows the field, so measure after toggling it
  const html = sheet(state, ui, new Date());
  el.sheet.hidden = !html;
  if (html) {
    const top = el.sheet.scrollTop;
    el.sheet.innerHTML = html;
    el.sheet.scrollTop = top;
  }
  requestAnimationFrame(fitDock);
}

export function refreshCards() {
  computeCards();
  renderComposer();
}

/** Replace the text and forget the choices made for the old one. */
export function setText(text) {
  ui.text = text;
  el.input.value = text;
  ui.splits = {};
  for (const name of PER_DRAFT) ui[name] = {};
  if (!text) ui.ignored = new Set();
  autogrow();
  reanalyze();
}

/** Categories picked for bets you haven't placed yet move along too, or placing them would bring the old one back. */
export function draftsFollow(from, to) {
  for (const choice of Object.values(ui.ov)) {
    for (const x of [choice, ...(choice.steps || [])]) {
      if (!x.path) continue;
      x.path = Tree.follow(state.tree, x.path, from, to);
      if (!x.path.length) delete x.path;
    }
  }
}

// ---------- place bets ----------
/** Tidy the words left over between tasks after some were cut out. */
const cleanJoins = (text) =>
  text
    .replace(/(?:[\s,;]*\b(?:and then|and|also|plus)\b[\s,;]*){2,}/gi, ' and ')
    .replace(/^[\s,;.]*(?:\b(?:and then|and|also|plus)\b)?[\s,;.]*/i, '')
    .replace(/[\s,;]*(?:\b(?:and then|and|also|plus)\b)?[\s,;]*$/i, '')
    .replace(/\n{2,}/g, '\n');

/** Remove placed/dismissed drafts from the input, keeping the others' choices. */
function removeDrafts(indices) {
  const drafts = ui.analysis.drafts;
  const keep = drafts.map((_, i) => i).filter((i) => !indices.includes(i));
  if (!keep.length) return setText('');
  let text = ui.text;
  for (const i of indices.slice().sort((a, b) => b - a))
    text = text.slice(0, drafts[i].start) + text.slice(drafts[i].end);
  const choices = {};
  keep.forEach((oldI, newI) => {
    if (ui.ov[oldI]) choices[newI] = ui.ov[oldI];
  });
  setText(cleanJoins(text));
  ui.ov = choices;
  reanalyze(false);
}

function placeOne(i, now) {
  const e = ui.eff[i];
  if (!e || !e.ready) return null;
  if (e.abstain) {
    const spec = {
      raw: e.raw.trim(),
      title: e.title,
      habit: e.abstain.habit,
      start: e.start,
      end: e.end,
      stake: e.bet.size,
    };
    return { e, learned: [], id: Abstain.create(state, spec, now).id };
  }
  const path = Tree.canonical(state.tree, e.path);
  Tree.ensurePath(state.tree, path);
  const learned = Cat.learn(state, e.title, path);
  const session = e.deadline ? null : Session.active(state, now) || Session.start(state, e.newSessionMin, now);
  const task = Tasks.create(
    state,
    {
      raw: e.raw.trim(),
      title: e.title,
      path,
      estimateMin: e.estimateMin || null,
      deadline: e.deadline ? e.deadline.getTime() : null,
      sessionId: session ? session.id : null,
      learned: Cat.receipt(learned),
      bet: e.bet,
    },
    now,
  );
  if (e.steps) Tasks.split(state, task, ui.ov[i].steps, now);
  return { e, learned, id: task.id };
}

function placedMessage(placed) {
  const msg =
    placed.length === 1
      ? `Bet placed: ${pct(chance(placed[0].e.bet))} on "${placed[0].e.title}".`
      : `${placed.length} bets placed.`;
  const learned = placed
    .flatMap((x) =>
      x.learned
        .filter((r) => r.fresh)
        .reverse()
        .slice(0, 2),
    )
    .slice(0, 2)
    .map((r) => `“${r.label}” → ${r.name}`);
  return msg + (learned.length ? ` Learned ${learned.join(', ')}.` : '');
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
  toast(placedMessage(placed), 3500);
  removeDrafts(indices.filter((i) => placed.some((x) => x.e === ui.eff[i])));
  setTab('bets');
  renderAll();
  lockIn(placed.map((x) => x.id));
}

const readyDrafts = () => ui.eff.map((e, i) => (e.ready ? i : -1)).filter((i) => i >= 0);

// ---------- buttons on the cards ----------
const choices = (i) => ui.ov[i] || (ui.ov[i] = {});

function setEstimate(i, min) {
  choices(i).estimateMin = min;
  ui.estOpen[i] = false;
  refreshCards();
}

/** { in: minutes } stays relative until the bet is taken. */
function pickedDeadline(data) {
  if (data.in) return { in: +data.in };
  return data.eod ? endOfDay(Date.now(), +data.eod) : null;
}

/** i: index of the draft. b: the button. */
const sheetActions = {
  tok(i, b) {
    const { key } = b.dataset;
    if (!ui.ignored.delete(key)) ui.ignored.add(key);
    reanalyze();
  },
  split(i, b) {
    const at = +b.dataset.at;
    ui.splits[at] = !ui.analysis.splits.find((x) => x.at === at).active;
    ui.ov = {};
    reanalyze();
  },
  'set-cat'(i, b) {
    choices(i).path = readPath(b.dataset.path);
    refreshCards();
  },
  async 'pick-cat'(i) {
    const e = ui.eff[i];
    const path = await pickCategory(null, e.path || (e.suggestions[0] || {}).path);
    if (!path) return;
    choices(i).path = path;
    refreshCards();
  },
  'toggle-est'(i) {
    ui.estOpen[i] = !ui.estOpen[i];
    renderComposer();
  },
  'set-est'(i, b) {
    setEstimate(i, +b.dataset.min);
  },
  async 'custom-est'(i) {
    const min = await askDuration('How long will it take?', '40m, 1.5h, 90');
    if (min) setEstimate(i, min);
  },
  'toggle-dl'(i) {
    ui.dlOpen[i] = !ui.dlOpen[i];
    renderComposer();
  },
  'set-dl'(i, b) {
    Object.assign(choices(i), { sessionMin: null, deadline: pickedDeadline(b.dataset) });
    ui.dlOpen[i] = false;
    refreshCards();
  },
  'set-session'(_, b) {
    // one session for every card that has no deadline yet
    ui.eff.forEach((e, i) => {
      if (e.deadline || e.abstain) return;
      choices(i).sessionMin = +b.dataset.min;
      ui.dlOpen[i] = false;
    });
    refreshCards();
  },
  async stake(i) {
    const { bet, range, priced } = ui.eff[i];
    const stake = await askStake({ p: chance(bet), range, now: bet.size, price: priced });
    if (!stake) return;
    choices(i).stake = stake;
    refreshCards();
  },
  async 'split-draft'(i) {
    const r = await stepEditor(draftParent(ui.eff[i]), { live: () => ui.eff[i].end, rows: choices(i).steps });
    if (!r) return;
    choices(i).steps = r.rows;
    refreshCards();
  },
  why(i) {
    ui.why[i] = !ui.why[i];
    renderComposer();
  },
  place(i) {
    place([i]);
  },
  'place-all'() {
    place(readyDrafts());
  },
  dismiss(i) {
    removeDrafts([i]);
  },
};

// ---------- events ----------
export function watchComposer() {
  let debounce;
  el.input.addEventListener('input', () => {
    ui.text = el.input.value;
    autogrow();
    el.backdrop.innerHTML = backdrop(ui.text, null);
    clearTimeout(debounce);
    debounce = setTimeout(reanalyze, 120);
  });
  el.input.addEventListener('scroll', () => {
    el.backdrop.scrollTop = el.input.scrollTop;
  });
  el.input.addEventListener('keydown', async (ev) => {
    if (ev.key === 'Escape') setText('');
    // Desktop: Enter takes every ready bet, Shift+Enter adds a line. Phones: Enter is a newline.
    if (ev.key !== 'Enter' || ev.shiftKey || isTouch()) return;
    ev.preventDefault();
    clearTimeout(debounce);
    await reanalyze();
    const ready = readyDrafts();
    if (ready.length) place(ready);
  });
  el.clear.addEventListener('click', () => {
    setText('');
    el.input.focus();
  });
  el.sheet.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (b && !b.disabled) sheetActions[b.dataset.act](+b.dataset.i, b);
  });
}
