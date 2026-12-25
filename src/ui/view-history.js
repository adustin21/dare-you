/* Settled bets and your record. State in, HTML out. */
import * as Dates from '../logic/dates.js';
import * as Tasks from '../logic/tasks.js';
import * as Tree from '../logic/tree.js';
import { settledAbstains } from './view-abstains.js';
import { spot } from './graphics.js';
import { esc, pct, signed, taskButton } from './html.js';

const { fmtDur, fmtWhen } = Dates;
const settled = (t) => t.status === 'won' || t.status === 'lost';
const colour = (delta) => (delta >= 0 ? 'win' : 'loss');

function stats(state, done) {
  const won = done.filter((t) => t.status === 'won').length;
  const right = done.filter((t) => t.bet.p >= 0.5 === (t.status === 'won')).length;
  const peak = Math.max(...state.user.history.map((h) => h.elo));
  return `<div class="stats">
      <div class="stat"><b>${won}–${done.length - won}</b><span>your record</span></div>
      <div class="stat"><b>${done.length ? pct(right / done.length) : '–'}</b><span>my calls right</span></div>
      <div class="stat"><b>${Math.round(peak)}</b><span>peak Elo</span></div></div>`;
}

function outcome(t) {
  if (t.status === 'won') return 'Done';
  return { failed: 'Failed', expired: 'Expired', continued: 'Ran out of time' }[t.reason] || 'Gave up';
}

/** How one attempt ended. */
const attemptLine = (t) =>
  `${outcome(t)} · I gave you ${pct(t.bet.p)}` +
  (t.bonus ? ' · good estimate +25%' : '') +
  (t.paid ? ` · ${Math.round(t.paid)} spent on extending` : '');

function attemptList(past) {
  if (past.length < 2) return '';
  const row = (t) =>
    `<li><span>${attemptLine(t)}</span><span class="${colour(t.eloDelta)}">${signed(t.eloDelta)}</span></li>`;
  return `<ol class="attempts">${past.map(row).join('')}</ol>`;
}

function historyCard(state, t, now) {
  const past = Tasks.attempts(state, t).filter(settled);
  const sum = past.reduce((s, x) => s + x.eloDelta, 0);
  const parent = Tasks.byId(state, t.parentId),
    steps = Tasks.progress(state, t);
  const took = t.actualMin
    ? ` · took ${fmtDur(t.actualMin)}${t.estimateMin ? ' of ' + fmtDur(t.estimateMin) : ''}`
    : '';
  const stepOf = parent ? ` · step of ${esc(parent.title)}` : '';
  const stepsDone = steps.total ? ` · ${steps.done} of ${steps.total} steps done` : '';
  let next = '';
  if (Tasks.next(state, t)) next = '<div class="meta">Trying again now.</div>';
  else if (t.status === 'lost') {
    next = `<div class="more">${taskButton('repeat', t, 'Repeat')}${steps.open ? '' : taskButton('split', t, 'Split')}</div>`;
  }
  return `<article class="card">
      <div class="row"><span class="title">${esc(t.title)}</span><span class="${colour(sum)}">${signed(sum)}</span></div>
      <div class="meta">${attemptLine(t)} · ${esc(Tree.label(t.path))}
        ${took} · ${esc(fmtWhen(t.resolvedAt, now))}${stepOf}${stepsDone}</div>
      ${attemptList(past)}
      ${next}</article>`;
}

/** One card per task: its latest settled attempt, with the earlier ones underneath. */
export function historyView(state, now) {
  const done = state.tasks.filter(settled);
  const abstains = settledAbstains(state, now);
  if (!done.length && !abstains.length)
    return stats(state, done) + `<div class="empty">${spot('history')}Resolved bets show up here.</div>`;
  const isLatest = (t) => {
    const n = Tasks.next(state, t);
    return !n || !settled(n);
  };
  const cards = done
    .filter(isLatest)
    .map((t) => ({ at: t.resolvedAt, html: historyCard(state, t, now) }))
    .concat(abstains)
    .sort((a, b) => b.at - a.at);
  return stats(state, done) + '<h2>History</h2>' + cards.map((c) => c.html).join('');
}
