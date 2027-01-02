/* Open bets: a card per task, a row per step. State in, HTML out. */
import * as Dates from '../logic/dates.js';
import * as Elo from '../logic/elo.js';
import * as Session from '../logic/session.js';
import * as Sparks from '../logic/sparks.js';
import * as Tasks from '../logic/tasks.js';
import * as Tree from '../logic/tree.js';
import { abstainCards } from './view-abstains.js';
import { spot } from './graphics.js';
import { button, dots, esc, pct, short, side, signed, stakes, taskButton } from './html.js';
import { icon } from './icons.js';

const { fmtDur, fmtLeft, fmtWhen } = Dates;
const DAY = 24 * 3600000;
const EXAMPLES = [
  'Finish one thing today and start another in 25 minutes',
  'Finish a task by Friday',
  "I won't eat sweets until 9pm",
  'Do something tomorrow 5pm ~2h #work',
];

const isOpen = (t) => t.status === 'open';

/** Bets Claude suggested: read from the clipboard, see suggest-actions.js. */
const suggestions = () =>
  `<div class="sg-open">${button('', 'data-act="suggestions"', "Claude's bets", 'content_paste')}</div>`;

// ---------- pieces ----------
/** Counts down by itself: updateClocks in session-actions.js updates every [data-left]. */
const leftSpan = (end, now) => `<span data-left data-end="${end}">${fmtLeft(end - now)} left</span>`;

/** label: the task's name, for a timer in a step row; it stays short until the timer has run. */
function timerButton(t, now, label) {
  const running = !!t.timer.since,
    spent = Elo.total(t, now);
  const name = `${running ? 'Pause' : 'Start'} timer${label ? ' for ' + esc(label) : ''}`;
  const time =
    label && !running && spent < 1 / 60 ? '' : `<span data-timer="${t.id}">${Dates.clock(spent * 60000)}</span>`;
  const attrs = `data-act="timer" data-id="${t.id}" aria-label="${name}"`;
  return button(`timer ${running ? 'running' : ''}`, attrs, time, running ? 'pause' : 'play_arrow');
}

function splitLabel(state, t) {
  const steps = Tasks.steps(state, t.id);
  return steps.some(isOpen) ? 'Edit steps' : steps.length ? 'Add steps' : 'Split';
}

const result = (t) => `<span class="${t.status === 'won' ? 'win' : 'loss'}">${signed(t.delta)}</span>`;
const settledTitle = (t) => `<span>${icon(t.status === 'won' ? 'check' : 'close')}${esc(t.title)}</span>${result(t)}`;

/** Steps done, or without steps the time that has passed. It makes waves while the timer runs. */
function progressBar(t, now, end, steps) {
  const bar = (value, attrs) =>
    `<m3e-linear-progress-indicator class="bar" variant="${t.timer.since ? 'wavy' : 'flat'}"` +
    ` value="${Math.min(100, Math.max(0, value)).toFixed(1)}" ${attrs}></m3e-linear-progress-indicator>`;
  if (steps.total)
    return bar((steps.done / steps.total) * 100, `aria-label="${steps.done} of ${steps.total} steps done"`);
  const passed = ((now - t.createdAt) / (end - t.createdAt)) * 100;
  return bar(passed, `aria-hidden="true" data-bar data-start="${t.createdAt}" data-end="${end}"`);
}

// ---------- card and row ----------
/** A top-level bet: title, one line of facts, the stakes, one bar, one row of buttons. The rest is behind the menu. */
function openCard(state, t, now, stepsHTML) {
  const end = Session.taskEnd(state, t),
    due = end <= now;
  const attempts = Tasks.attempts(state, t).length,
    sparks = Sparks.doneFor(state, t.id);
  const urgent = end - now < (end - t.createdAt) * 0.1;
  const when = esc(fmtWhen(end, now));
  const facts = dots([
    esc(Tree.label(t.path)),
    t.estimateMin && fmtDur(t.estimateMin),
    due ? 'was due ' + when : t.deadline ? 'due ' + when : 'this session',
    !due && leftSpan(end, now),
    attempts > 1 && `attempt ${attempts}`,
    sparks > 0 && `${sparks} spark${sparks > 1 ? 's' : ''}`,
  ]);
  const status = due
    ? '<div class="due-h">Time\'s up. Did you make it?</div>' +
      `<div class="meta">No answer by ${esc(fmtWhen(end + DAY, now))} counts as a loss.</div>`
    : progressBar(t, now, end, Tasks.progress(state, t));
  const buttons = due
    ? taskButton('continue', t, 'Continue') +
      taskButton('failed', t, 'Failed', 'outlined end') +
      taskButton('done', t, 'I made it', 'filled')
    : timerButton(t, now) + taskButton('split', t, splitLabel(state, t)) + taskButton('done', t, 'Done', 'filled end');
  const badge = `<span class="p-badge ${side(t.bet.p)}" title="My odds when you took the bet">${pct(t.bet.p)}</span>`;
  return `<article class="card ${due ? 'due' : urgent ? 'urgent' : ''}" data-id="${t.id}">
      <div class="card-h"><span class="title">${esc(t.title)}</span>
        <button type="button" class="icon-btn" data-act="menu" data-id="${t.id}" aria-label="More for ${esc(t.title)}">${icon('more_vert')}</button></div>
      <div class="meta">${facts}</div>
      <div class="stake">${badge}<span>${stakes(t.bet, true)}</span></div>
      ${status}
      <div class="act-row">${buttons}</div>${stepsHTML}</article>`;
}

function stepButtons(state, t, now, due) {
  if (due) {
    return (
      taskButton('done', t, 'I made it') +
      taskButton('failed', t, 'Failed') +
      taskButton('continue', t, 'Continue') +
      taskButton('split', t, 'Split')
    );
  }
  return (
    taskButton('split', t, splitLabel(state, t)) +
    taskButton('extend', t, 'Extend') +
    (Tasks.isFree(state, t, now) ? taskButton('cancel', t, 'Cancel bet') : taskButton('giveup', t, 'Give up'))
  );
}

/** A step: one row. Tapping it shows its actions; a step whose time is up shows them by itself. */
function stepRow(state, t, now, view, inner) {
  const end = Session.taskEnd(state, t),
    due = end <= now,
    open = view.openStep === t.id;
  const parent = Tasks.byId(state, t.parentId);
  const parentEnd = parent && isOpen(parent) ? Session.taskEnd(state, parent) : null;
  const sub = due
    ? "Time's up. Did you make it?"
    : dots([t.estimateMin && fmtDur(t.estimateMin), short(t.bet), end !== parentEnd && leftSpan(end, now)]);
  const tick = due
    ? ''
    : `<button type="button" class="icon-btn tick" data-act="done" data-id="${t.id}"` +
      ` aria-label="Finish ${esc(t.title)}"><i></i></button>`;
  const main =
    `<button type="button" class="step-main" data-act="open-step" data-id="${t.id}"` +
    ` aria-expanded="${open || due}"><span class="nm">${esc(t.title)}</span><span class="sub">${sub}</span></button>`;
  const category = `<button type="button" class="link" data-act="recat" data-id="${t.id}">${esc(Tree.label(t.path))}</button>`;
  const details =
    open || due
      ? `<div class="step-x"><div class="meta">${category} · ${due ? 'was due' : 'due'} ${esc(fmtWhen(end, now))}</div>` +
        `<div class="more">${stepButtons(state, t, now, due)}</div></div>`
      : '';
  return `<li class="step ${due ? 'due' : ''} ${open ? 'open' : ''}"><div class="step-r">
        ${tick}
        ${main}
        ${due ? '' : timerButton(t, now, t.title)}</div>
      ${details}${inner}</li>`;
}

/** A task that is already lost or won but still has open steps underneath. */
const settledCard = (
  state,
  t,
  stepsHTML,
) => `<article class="card" data-id="${t.id}"><div class="row"><span class="title">${esc(t.title)}</span>${result(t)}</div>
        <div class="meta">${t.status === 'won' ? 'Done' : 'Lost, now going step by step'} · ${esc(Tree.label(t.path))}</div>
        <div class="act-row">${taskButton('split', t, splitLabel(state, t))}</div>${stepsHTML}</article>`;

/** Finished steps, folded into one line. */
function settledSteps(parent, list, open) {
  if (!list.length) return '';
  const won = list.filter((t) => t.status === 'won').length,
    lost = list.length - won;
  const rows = list.map((t) => `<li class="stepdone">${settledTitle(t)}</li>`).join('');
  return (
    `<li><details data-done="${parent.id}" ${open ? 'open' : ''}>` +
    `<summary>${icon('chevron_right')}${dots([won && `${won} done`, lost && `${lost} lost`])}</summary><ul>${rows}</ul></details></li>`
  );
}

// ---------- the view ----------
function emptyView(state) {
  const setup = '<m3e-button class="btn" variant="tonal" size="small" data-act="wizard">Set up categories</m3e-button>';
  const examples = EXAMPLES.map((x) => `<button type="button" class="example" data-act="example">${esc(x)}</button>`);
  return `<div class="empty">${spot('casino-fill')}<p><b>No open bets.</b><br>Type what you'll get done below and I'll bet on whether you actually will.</p>
        ${state.tree.children.length ? '' : setup}
        <div class="examples">${examples.join('')}</div></div>`;
}

/** Every open bet's top-level task, settled or not. */
function rootsOf(state, open) {
  const roots = new Set();
  for (const t of open) {
    let root = t;
    for (let p = Tasks.byId(state, t.parentId); p; p = Tasks.byId(state, p.parentId)) root = p;
    roots.add(root);
  }
  return [...roots];
}

/** view: { openStep: id, openDone: Set of parent ids whose finished steps are shown } */
export function betsView(state, now, view) {
  view = view || { openDone: new Set() };
  const open = state.tasks.filter(isOpen);
  const abstains = abstainCards(state, now);
  if (!open.length && !abstains.length) return suggestions() + emptyView(state);

  const live = (t) => isOpen(t) || Tasks.steps(state, t.id).some(live);
  const soonest = (t) =>
    Math.min(isOpen(t) ? Session.taskEnd(state, t) : Infinity, ...Tasks.steps(state, t.id).map(soonest));
  const byTime = (a, b) => a.at - b.at;
  const order = (list) =>
    list
      .map((t) => ({ t, at: soonest(t) }))
      .sort(byTime)
      .map((x) => x.t);

  const stepsOf = (parent) => {
    const all = Tasks.steps(state, parent.id);
    if (!all.length) return '';
    const rows = order(all.filter(live)).map((t) =>
      isOpen(t)
        ? stepRow(state, t, now, view, stepsOf(t))
        : `<li class="step"><div class="stepdone">${settledTitle(t)}</div>${stepsOf(t)}</li>`,
    );
    return `<ul class="steps">${rows.join('')}
        ${settledSteps(
          parent,
          all.filter((t) => !live(t)),
          view.openDone.has(parent.id),
        )}</ul>`;
  };
  const card = (t) => (isOpen(t) ? openCard(state, t, now, stepsOf(t)) : settledCard(state, t, stepsOf(t)));
  const countOpen = (t) => Tasks.steps(state, t.id).reduce((n, s) => n + countOpen(s), isOpen(t) ? 1 : 0);
  const tasks = order(rootsOf(state, open)).map((t) => ({ at: soonest(t), n: countOpen(t), html: card(t) }));
  const section = (name, list) =>
    list.length
      ? `<h2>${name} <span class="count">${list.reduce((n, x) => n + (x.n || 1), 0)}</span></h2>` +
        list.map((x) => x.html).join('')
      : '';
  const waits = (x) => x.at <= now,
    runs = (x) => !waits(x);
  // what waits for an answer comes first, whatever kind of bet it is; it counts cards, not their steps
  const waiting = [...tasks, ...abstains]
    .filter(waits)
    .sort(byTime)
    .map(({ html }) => ({ html }));
  return (
    suggestions() +
    section('Waiting for you', waiting) +
    section('Open bets', tasks.filter(runs)) +
    section('Holding out', abstains.filter(runs))
  );
}
