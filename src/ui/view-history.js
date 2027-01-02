/* Settled bets and your record. State in, HTML out. */
import * as Dates from '../logic/dates.js';
import * as Tasks from '../logic/tasks.js';
import * as Tree from '../logic/tree.js';
import * as Suggest from '../logic/suggest.js';
import { settledAbstains } from './view-abstains.js';
import { spot } from './graphics.js';
import { coins, esc, pct, signed, taskButton } from './html.js';

const { fmtDur, fmtWhen } = Dates;
const settled = (t) => t.status === 'won' || t.status === 'lost';
const colour = (delta) => (delta >= 0 ? 'win' : 'loss');

function stats(state, done) {
  const won = done.filter((t) => t.status === 'won').length;
  const right = done.filter((t) => t.bet.p >= 0.5 === (t.status === 'won')).length;
  return `<div class="stats">
      <div class="stat"><b>${won}–${done.length - won}</b><span>your record</span></div>
      <div class="stat"><b>${done.length ? pct(right / done.length) : '–'}</b><span>my calls right</span></div>
      <div class="stat"><b>${coins(state.user.best)}</b><span>most coins</span></div></div>${claudeStats(state)}`;
}

/** Claude's bets next to yours, once you have taken some. */
function claudeStats(state) {
  const { claude, yours } = Suggest.record(state);
  if (!claude.offered) return '';
  const rate = (x) => (x.settled ? pct(x.won / x.settled) : '–');
  return `<div class="stats">
      <div class="stat"><b>${claude.taken}/${claude.offered}</b><span>Claude's bets taken</span></div>
      <div class="stat"><b>${rate(claude)}</b><span>of them won</span></div>
      <div class="stat"><b>${rate(yours)}</b><span>of yours won</span></div></div>`;
}

function outcome(t) {
  if (t.status === 'won') return 'Done';
  return { failed: 'Failed', expired: 'Expired', continued: 'Ran out of time' }[t.reason] || 'Gave up';
}

const CHART = { bets: 60, w: 320, h: 80 };
/** What all bets won and lost together, bet by bet. Cards are not in it: they are spent, not lost. */
function netChart(history) {
  const nets = history.slice(-CHART.bets).map((x) => x.net);
  if (nets.length < 2) return '';
  const top = Math.max(0, ...nets),
    span = top - Math.min(0, ...nets) || 1;
  const y = (v) => (((top - v) / span) * CHART.h).toFixed(1);
  const line = nets.map((v, i) => `${((i / (nets.length - 1)) * CHART.w).toFixed(1)},${y(v)}`).join(' ');
  const net = nets.at(-1),
    last = nets.length - 1;
  return `<figure class="card net"><figcaption class="row"><span>Won and lost on bets</span><b>${signed(net)}</b></figcaption>
      <div class="net-plot" style="--end:${((y(net) / CHART.h) * 100).toFixed(1)}%;--zero:${((y(0) / CHART.h) * 100).toFixed(1)}%"><svg viewBox="0 0 ${CHART.w} ${CHART.h}" preserveAspectRatio="none" role="img" aria-label="${signed(net)} coins after your bets">
        <polygon points="0,${y(0)} ${line} ${CHART.w},${y(0)}"/><polyline points="${line}"/></svg></div>
      <div class="meta">Your latest ${last === 1 ? 'result' : `${last} results`}, sparks included. The dashed line is zero.</div></figure>`;
}

/** How one attempt ended. */
const attemptLine = (t) =>
  `${outcome(t)} · I gave you ${pct(t.bet.p)}` +
  (t.bonus ? ' · good estimate +25%' : '') +
  (t.surprise > 1 ? ` · surprise ×${t.surprise}` : '') +
  (t.paid ? ` · ${coins(t.paid)} spent on extending` : '');

function attemptList(past) {
  if (past.length < 2) return '';
  const row = (t) =>
    `<li><span>${attemptLine(t)}</span><span class="${colour(t.delta)}">${signed(t.delta)}</span></li>`;
  return `<ol class="attempts">${past.map(row).join('')}</ol>`;
}

function historyCard(state, t, now) {
  const past = Tasks.attempts(state, t).filter(settled);
  const sum = past.reduce((s, x) => s + x.delta, 0);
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
  const abstains = settledAbstains(state, now),
    chart = netChart(state.user.history);
  if (!done.length && !abstains.length)
    return stats(state, done) + chart + `<div class="empty">${spot('history')}Resolved bets show up here.</div>`;
  const isLatest = (t) => {
    const n = Tasks.next(state, t);
    return !n || !settled(n);
  };
  const cards = done
    .filter(isLatest)
    .map((t) => ({ at: t.resolvedAt, html: historyCard(state, t, now) }))
    .concat(abstains)
    .sort((a, b) => b.at - a.at);
  return stats(state, done) + chart + '<h2>History</h2>' + cards.map((c) => c.html).join('');
}
