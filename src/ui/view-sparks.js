/* The Sparks tab: the spark that is running, or what to start next. State in, HTML out. */
import { clock, fmtSpan, sameDay } from '../logic/dates.js';
import * as Sparks from '../logic/sparks.js';
import { spot } from './graphics.js';
import { button, esc, pct, signed, stakes } from './html.js';
import { icon } from './icons.js';

const act = (cls, name, x, label, iconName) =>
  button(cls, `data-act="${name}"${x ? ` data-ref="${x.id}"` : ''}`, label, iconName);

/** "I'll start X within N minutes", as HTML. */
const sparkLine = ({ title, windowMin }) =>
  `I'll start <b>${esc(title)}</b> within <b>${fmtSpan(Sparks.seconds(windowMin))}</b>.`;

/** The end of a countdown looks urgent; a longer one also blinks on the whole screen (.long in style.css). */
const LAST_MS = 10000,
  LAST_LONG_MS = 15000;
const isLong = (x) => Sparks.seconds(x.windowMin) > 60;

/** Time left and a bar whose plain part, the time left, shrinks towards the stop on the left (dir) while the used time grows in as a wave: updateClocks in session-actions.js updates every [data-down], moveCountdowns every [data-count]. */
const time = (x, now) =>
  `<div class="spark-clock ${isLong(x) ? 'long' : ''}" role="timer" data-down data-last="${isLong(x) ? LAST_LONG_MS : LAST_MS}" data-end="${Sparks.endOf(x)}">${clock(Math.max(0, Sparks.endOf(x) - now))}</div>`;
const bar = (x, now) =>
  `<m3e-linear-progress-indicator class="bar" variant="wavy" dir="rtl" aria-hidden="true" data-count data-start="${x.createdAt}"` +
  ` data-end="${Sparks.endOf(x)}" value="${(((now - x.createdAt) / (Sparks.endOf(x) - x.createdAt)) * 100).toFixed(1)}"></m3e-linear-progress-indicator>`;

const started = (x) => act('filled big', 'spark-start', x, 'I started', 'check');
/** Goes away by itself when cancelling is no longer free. */
const cancel = (x, now) =>
  Sparks.canCancel(x, now)
    ? button('text', `data-act="spark-cancel" data-ref="${x.id}" data-until="${Sparks.freeUntil(x)}"`, 'Cancel bet')
    : '';

/** The countdown on the whole screen, laid out like the result of a bet. */
export const countdownScreen = (x, now) =>
  `<div class="result-b"><p>${sparkLine(x)}</p>${time(x, now)}<p>${stakes(x.bet, true)}</p></div>
    <div class="result-f">${bar(x, now)}${started(x)}
      <div class="going-more">${cancel(x, now)}${button('text', 'data-act="hide"', 'Hide')}</div></div>`;

/** The same on the tab, for when the big one is hidden. */
const runningCard = (x, now) =>
  `<article class="card spark waiting" data-id="${x.id}">
      <div>${sparkLine(x)}</div>
      ${time(x, now)}${bar(x, now)}
      <div class="stake"><span class="p-badge for">${pct(x.bet.p)}</span><span>${stakes(x.bet, true)}</span></div>
      <div class="actions">${act('text', 'spark-open', x, 'Full screen')}${started(x)}</div></article>`;

/** A second try after a loss, or a new one. */
function nextCard(state, now) {
  const lost = Sparks.comeback(state, now);
  if (lost)
    return `<article class="card spark"><span class="title">Try again?</span>
      <div class="meta">You didn't start “${esc(lost.title)}”. A second try pays 50% more.</div>
      <div class="actions">${act('text', 'spark-new', null, 'Something else')}${act('filled big', 'spark-comeback', lost, 'Try again', 'bolt')}</div></article>`;
  return `<div class="empty">${spot('bolt-fill')}<p><b>Bet on starting.</b><br>Pick one thing and start it before the countdown ends. Starting is all it takes to win.</p>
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

const REASON = { done: 'Started', late: 'Too late', stopped: 'Stopped early' };

function today(state, now) {
  const list = state.sparks.filter((x) => x.delta != null && sameDay(new Date(x.resolvedAt), new Date(now))).reverse();
  if (!list.length) return '';
  const won = list.filter((x) => x.status === 'won');
  const row = (x) =>
    `<li><span>${icon(x.status === 'won' ? 'check' : 'close')}${esc(x.title)} <small>${REASON[x.reason]} · ${fmtSpan(Sparks.seconds(x.windowMin), true)}${x.surprise > 1 ? ` · surprise ×${x.surprise}` : ''}</small></span>
      <span class="${x.status === 'won' ? 'win' : 'loss'}">${signed(x.delta)}</span></li>`;
  return `<h2>Today <span class="count">${won.length} won</span></h2>
    <article class="card"><ul class="sparklist">${list.map(row).join('')}</ul></article>`;
}

export function sparksView(state, now) {
  const x = Sparks.current(state);
  return (x ? runningCard(x, now) : nextCard(state, now) + fromBets(state)) + today(state, now);
}
