/* The Sparks tab: the spark that is running, or what to start next. State in, HTML out. */
import { clock, fmtDur, sameDay } from '../logic/dates.js';
import * as Sparks from '../logic/sparks.js';
import { spot } from './graphics.js';
import { button, esc, pct, signed, stakes } from './html.js';
import { icon } from './icons.js';

const act = (cls, name, x, label, iconName) =>
  button(cls, `data-act="${name}"${x ? ` data-ref="${x.id}"` : ''}`, label, iconName);

/** Counts down in seconds: updateClocks in session-actions.js updates every [data-down]. */
const countdown = (end, now) =>
  `<div class="spark-clock" role="timer" data-down data-end="${end}">${clock(Math.max(0, end - now))}</div>`;

function runningCard(x, now) {
  const end = Sparks.endOf(x);
  const bar =
    `<m3e-linear-progress-indicator class="bar" variant="wavy" aria-hidden="true" data-bar data-start="${x.startedAt}"` +
    ` data-end="${end}" value="${(((now - x.startedAt) / (end - x.startedAt)) * 100).toFixed(1)}"></m3e-linear-progress-indicator>`;
  const [note, buttons] = x.startedAt
    ? [
        `Keep at it for ${x.blockMin} minutes. You can turn the screen off.`,
        act('outlined big', 'spark-stop', x, 'I stopped'),
      ]
    : [
        `Start before the time runs out, then keep at it for ${x.blockMin} minutes.`,
        (Sparks.canCancel(x, now) ? act('text', 'spark-cancel', x, 'Cancel') : '') +
          act('filled big', 'spark-start', x, 'Start now', 'play_arrow'),
      ];
  return `<article class="card spark ${x.startedAt ? '' : 'waiting'}" data-id="${x.id}">
      <span class="title">${esc(x.title)}</span>
      ${countdown(end, now)}
      ${x.startedAt ? bar : ''}
      <div class="meta">${note}</div>
      <div class="stake"><span class="p-badge for">${pct(x.bet.p)}</span><span>${stakes(x.bet)}</span></div>
      <div class="actions">${buttons}</div></article>`;
}

/** What to do after the last one: the next, or a smaller one that makes up for a loss. */
function nextCard(state, now) {
  const lost = Sparks.comeback(state, now),
    last = Sparks.last(state);
  if (lost)
    return `<article class="card spark"><span class="title">Try ${Sparks.SMALL} minutes?</span>
      <div class="meta">“${esc(lost.title)}” didn't work out. A smaller spark pays 50% more.</div>
      <div class="actions">${act('text', 'spark-new', null, 'Something else')}${act('filled big', 'spark-comeback', lost, 'Try again', 'bolt')}</div></article>`;
  const row = Sparks.chainMin(state, now);
  if (last && last.status === 'won' && row)
    return `<article class="card spark"><span class="title">${row >= Sparks.BREAK_AFTER ? 'Time for a break' : 'Keep going?'}</span>
      <div class="meta">${fmtDur(row)} of sparks in a row.${row >= Sparks.BREAK_AFTER ? ' Rest a little before the next one.' : ''}</div>
      <div class="actions">${act('text', 'spark-new', null, 'Something else')}${act('filled big', 'spark-next', last, 'Next spark', 'bolt')}</div></article>`;
  return `<div class="empty">${spot('bolt-fill')}<p><b>Bet on starting.</b><br>Pick one thing, start within minutes and keep at it for a short while. You don't have to finish.</p>
      ${act('filled big', 'spark-new', null, 'New spark', 'bolt')}</div>`;
}

/** Open bets that could use a start. */
function fromBets(state) {
  const tasks = state.tasks.filter((t) => t.status === 'open').slice(-5);
  if (!tasks.length) return '';
  const rows = tasks.map(
    (t) => `<button type="button" class="example" data-act="spark-task" data-ref="${t.id}">${esc(t.title)}</button>`,
  );
  return `<h2>Start one of your bets</h2><div class="examples">${rows.join('')}</div>`;
}

const REASON = { done: 'Done', late: "Didn't start in time", stopped: 'Stopped early' };

function today(state, now) {
  const list = state.sparks
    .filter((x) => x.eloDelta != null && sameDay(new Date(x.resolvedAt), new Date(now)))
    .reverse();
  if (!list.length) return '';
  const won = list.filter((x) => x.status === 'won');
  const min = won.reduce((s, x) => s + x.blockMin, 0);
  const row = (x) =>
    `<li><span>${icon(x.status === 'won' ? 'check' : 'close')}${esc(x.title)} <small>${REASON[x.reason]} · ${x.blockMin}m</small></span>
      <span class="${x.status === 'won' ? 'win' : 'loss'}">${signed(x.eloDelta)}</span></li>`;
  return `<h2>Today <span class="count">${won.length} won · ${fmtDur(min)}</span></h2>
    <article class="card"><ul class="sparklist">${list.map(row).join('')}</ul></article>`;
}

export function sparksView(state, now) {
  const x = Sparks.current(state);
  return (x ? runningCard(x, now) : nextCard(state, now) + fromBets(state)) + today(state, now);
}
