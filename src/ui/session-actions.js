/* The session button, and everything that happens because time passes. */
import { MIN, clock, fmtDur, fmtLeft } from '../logic/dates.js';
import * as Elo from '../logic/elo.js';
import * as Session from '../logic/session.js';
import * as Tasks from '../logic/tasks.js';
import { reanalyze, refreshCards } from './composer.js';
import { askDuration } from './deadline-picker.js';
import { askChoice, askConfirm } from './dialogs.js';
import { $$, toast } from './dom.js';
import { resultOpen } from './motion.js';
import { commit, setTab } from './render.js';
import { canSettleUp, settleUp } from './settle-up.js';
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
let missed = []; // ran out while a result was open: the sheet asks at the next check

/** Settle what ran out. Runs every 15 seconds, and at once when a countdown reaches zero. */
export function checkDeadlines() {
  const { due, lost, changed } = Session.tick(state, Date.now());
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
  if (changed) commit();
  const ask = [...missed.filter((t) => t.status === 'open'), ...due, ...lost];
  missed = resultOpen() ? ask : [];
  if (ask.length && canSettleUp()) settleUp(ask);
  if (ui.analysis) reanalyze(); // relative deadlines keep moving until you bet
}

/** Every second: countdowns, progress bars and timers, without drawing the views again. */
export function updateClocks() {
  const now = Date.now();
  if ($$('[data-left]').some((n) => +n.dataset.end <= now)) checkDeadlines();
  for (const n of $$('[data-left]')) {
    n.textContent = fmtLeft(+n.dataset.end - now) + (n.closest('#session-pill') ? '' : ' left');
  }
  for (const n of $$('[data-bar]')) {
    const start = +n.dataset.start,
      end = +n.dataset.end;
    n.value = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
  }
  for (const n of $$('[data-timer]')) {
    const t = Tasks.byId(state, n.dataset.timer);
    if (t) n.textContent = clock(Elo.total(t, now) * MIN);
  }
}
