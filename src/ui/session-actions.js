/* The session button, and everything that happens because time passes. */
import { MIN, clock, fmtDur, fmtLeft } from '../logic/dates.js';
import * as Abstain from '../logic/abstain.js';
import * as Elo from '../logic/elo.js';
import * as Session from '../logic/session.js';
import * as Sparks from '../logic/sparks.js';
import * as Tasks from '../logic/tasks.js';
import { reanalyze, refreshCards } from './composer.js';
import { askDuration } from './deadline-picker.js';
import { askChoice, askConfirm } from './dialogs.js';
import { $$, toast } from './dom.js';
import { moveCountdowns, resultOpen } from './motion.js';
import { commit, setTab } from './render.js';
import { canSettleUp, settleUp } from './settle-up.js';
import { closeCountdown, showSpark } from './spark-actions.js';
import { state, ui } from './state.js';

// ---------- the button ----------
async function endSession(session) {
  const n = state.tasks.filter((t) => t.status === 'open' && !t.deadline && t.sessionId === session.id).length;
  const body = n ? `I'll ask you about ${n} open session bet${n > 1 ? 's' : ''}.` : '';
  if (!(await askConfirm('End the session now?', 'End session', body))) return;
  Session.stop(state, Date.now());
  const { due } = Session.tick(state, Date.now());
  toast(
    due.length
      ? `Session over. How did ${due.length === 1 ? 'the bet' : `the ${due.length} bets`} go?`
      : 'Session over.',
  );
  if (due.length) setTab('bets');
  commit();
  refreshCards();
  if (due.length && canSettleUp()) settleUp(due);
}

async function startSession() {
  const options = [30, 60, 90, 120, 180, 240].map((m) => ({ label: fmtDur(m), value: m }));
  options.push({ label: 'Custom…', value: 'custom' });
  let min = await askChoice('Start a session', options, 'Bets without a deadline must be done before it ends.');
  if (min === 'custom') min = await askDuration('Session length', '45m, 2.5h');
  if (!min) return;
  Session.start(state, min, Date.now());
  commit();
  refreshCards();
}

export function onSessionButton() {
  const session = Session.active(state);
  return session ? endSession(session) : startSession();
}

// ---------- time passes ----------
const LAST_MS = 10000; // the end of a countdown looks urgent
let missed = []; // ran out while a result was open: the sheet asks at the next check

/** Settle what ran out. Runs every 15 seconds, and at once when a countdown reaches zero. */
export function checkDeadlines() {
  const now = Date.now(),
    { due, lost, changed } = Session.tick(state, now),
    sparks = Sparks.tick(state, now),
    abstains = Abstain.tick(state, now);
  if (due.length) {
    toast(
      due.length === 1
        ? `Time's up on “${due[0].title}”. Did you make it?`
        : `Time's up on ${due.length} bets. Did you make them?`,
      4000,
    );
  } else if (lost.length) {
    toast(
      lost.length === 1
        ? `No answer on “${lost[0].title}”, so I win that one.`
        : `No answer on ${lost.length} bets, so I win them.`,
      4000,
    );
  }
  if (abstains.due.length && !due.length) toast(`“${abstains.due[0].title}”: still clean?`, 4000);
  if (abstains.ended.length) toast(`No answer on “${abstains.ended[0].title}”, so I win that one.`, 4000);
  for (const x of sparks.settled) {
    if (closeCountdown() || canSettleUp()) showSpark(x);
    else toast(x.status === 'won' ? `Spark won: “${x.title}”.` : `Spark lost: you didn't start “${x.title}”.`, 4000);
  }
  if (changed || sparks.changed || abstains.changed) commit();
  const ask = [...missed.filter((t) => t.status === 'open'), ...due, ...lost];
  missed = resultOpen() ? ask : [];
  if (ask.length && canSettleUp()) settleUp(ask);
  if (ui.analysis) reanalyze(); // relative deadlines keep moving until you bet
}

/** Every second: countdowns, progress bars and timers, without drawing the views again. */
export function updateClocks() {
  const now = Date.now();
  if ($$('[data-left], [data-down]').some((n) => +n.dataset.end <= now)) checkDeadlines();
  for (const n of $$('[data-left]')) {
    n.textContent = fmtLeft(+n.dataset.end - now) + (n.closest('#session-pill') ? '' : ' left');
  }
  for (const n of $$('[data-down]')) {
    const left = Math.max(0, +n.dataset.end - now);
    n.textContent = clock(left);
    n.classList.toggle('last', left <= LAST_MS);
  }
  moveCountdowns();
  for (const n of $$('[data-bar]')) {
    const start = +n.dataset.start,
      end = +n.dataset.end;
    n.value = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
  }
  for (const n of $$('[data-until]')) n.hidden = now >= +n.dataset.until;
  for (const n of $$('[data-timer]')) {
    const t = Tasks.byId(state, n.dataset.timer);
    if (t) n.textContent = clock(Elo.total(t, now) * MIN);
  }
}
