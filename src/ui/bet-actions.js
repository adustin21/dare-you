/* What you can do with a bet: finish, fail, give up, get more time, edit its steps, cancel, move it to another category. */
import * as Cat from '../logic/categorizer.js';
import { fmtDur, fmtWhen } from '../logic/dates.js';
import * as Elo from '../logic/elo.js';
import * as Session from '../logic/session.js';
import * as Stakes from '../logic/stakes.js';
import * as Tasks from '../logic/tasks.js';
import * as Tree from '../logic/tree.js';
import { pickCategory } from './category-picker.js';
import { askDuration, whenChips, whenEnd, whenField } from './deadline-picker.js';
import { askChoice, askConfirm, askMenu, closeDialog, dialog, head } from './dialogs.js';
import { el, toast } from './dom.js';
import { choiceBar, coins, esc, odds, pct, stakeBar, stakes } from './html.js';
import { showOutcome } from './motion.js';
import { commit, renderAll, setTab } from './render.js';
import { save, state, ui } from './state.js';
import { sparkTask } from './spark-actions.js';
import { stepEditor } from './step-editor.js';

const lossOf = (t) => Stakes.lossOf(state, t, Date.now());
const lossText = (t) => (lossOf(t) ? `${coins(lossOf(t))} coins` : 'nothing');

/** Shows the result; the promise resolves when that screen has closed. */
function lose(t, reason, note) {
  const now = Date.now();
  const delta = Elo.resolve(state, t, 0, Elo.total(t, now) || null, now, reason);
  save(); // before anything on screen can go wrong
  return showOutcome(t, delta, { head: 'I called it.', note, back: t.bet.stake + delta });
}

// ---------- finish ----------
/** Ask how long it took. Resolves to minutes, null (skipped or unreadable), or undefined when dismissed. */
async function askActual(t) {
  const options = [0.5, 1, 1.5, 2]
    .map((f) => Math.max(5, Math.round((t.estimateMin * f) / 5) * 5))
    .filter((v, i, all) => all.indexOf(v) === i)
    .map((v) => ({ label: fmtDur(v), value: v }));
  options.push({ label: 'Custom…', value: 'custom' }, { label: 'Skip', value: 'skip' });
  const note = `You estimated ${fmtDur(t.estimateMin)}. This teaches me your real pace.`;
  const v = await askChoice('Nice. How long did it take?', options, note);
  if (v === null) return undefined;
  if (v === 'custom') return askDuration('How long did it take?', '40m, 1.5h');
  return v === 'skip' ? null : v;
}

/** Open steps below t count as done too. Returns what they won, and the stakes that are free again. */
function winSteps(t, now) {
  const sum = { delta: 0, back: 0 };
  const add = ({ delta, back }) => {
    sum.delta += delta;
    sum.back += back;
  };
  for (const s of Tasks.steps(state, t.id)) {
    add(winSteps(s, now));
    if (s.status !== 'open' || Tasks.isDue(state, s, now)) continue;
    const min = Elo.total(s, now);
    add({ delta: Elo.resolve(state, s, 1, min >= 1 ? min : null, now, 'done'), back: s.bet.stake });
  }
  return sum;
}

async function finish(t) {
  const now = Date.now();
  const open = Tasks.steps(state, t.id).filter((s) => s.status === 'open' && !Tasks.isDue(state, s, now)).length;
  if (
    open &&
    !(await askConfirm(
      'Finish everything?',
      'All done',
      `${open} open step${open > 1 ? 's' : ''} of “${t.title}” will count as done too.`,
    ))
  )
    return;
  let actual = Elo.total(t, now);
  if (actual < 1) actual = null;
  if (actual == null && t.estimateMin) {
    // no estimate, no question
    actual = await askActual(t);
    if (actual === undefined) return;
  }
  if (t.status !== 'open') return;
  const steps = winSteps(t, now);
  const delta = Elo.resolve(state, t, 1, actual, now, 'done') + steps.delta;
  const praise = t.bonus
    ? 'Good planning: +25%.'
    : t.bet.p < 0.5
      ? `You beat my ${pct(t.bet.p)} bet.`
      : 'As I expected.';
  save();
  const shown = showOutcome(t, delta, { head: praise, back: t.bet.stake + steps.back });
  commit();
  await shown;
  const parent = Tasks.byId(state, t.parentId);
  if (!parent || parent.status !== 'open' || Tasks.isDue(state, parent, now)) return;
  const g = Tasks.progress(state, parent);
  if (g.done !== g.total) return;
  if (await askConfirm(`Is “${parent.title}” done too?`, 'Yes, done', 'That was its last step.')) return finish(parent);
}

// ---------- more time ----------
const REPLAN = {
  extend: {
    // before the deadline
    title: 'Extend the deadline',
    cost: (t) => Tasks.extendCost(t),
    why: (cost) =>
      cost
        ? `Moving the deadline costs ${coins(cost)} coins, half of the stake. The rest stays on the bet.`
        : 'This bet is on the house, so moving the deadline only halves what it pays.',
  },
  continue: {
    // time is up
    title: 'Continue this task',
    cost: lossOf,
    why: (cost) =>
      `This attempt is lost${cost ? `, and its ${coins(cost)} coins are gone` : ''}. Then a new bet starts.`,
  },
  repeat: {
    // already lost
    title: 'Try again',
    cost: () => 0,
    why: () => 'A new bet on the same task. Your tracked time carries over.',
  },
};

const progressChoice = (current) =>
  choiceBar(
    'How far did you get?',
    [0, 0.25, 0.5, 0.75].map((v) => ({
      label: v ? pct(v) : '0%',
      attrs: `data-act="prog" data-v="${v}"`,
      on: current === v,
    })),
  );

/** Your progress so far, rounded down to one of the chips. */
function knownProgress(t) {
  const g = Tasks.progress(state, t);
  const known = Math.max(t.base ? t.base.progress : 0, g.total ? g.done / g.total : 0);
  return Math.min(0.75, Math.floor(known * 4) / 4);
}

function replan(t, mode) {
  const { title, cost: costOf, why } = REPLAN[mode];
  const extending = mode === 'extend',
    cost = costOf(t);
  const allowSession = !extending && !!Session.active(state);
  let prog = knownProgress(t),
    picked = null,
    typed = '',
    level = 'suggested'; // how much to stake
  const $d = (s) => el.dlg.querySelector(s);

  const problem = (end, now) => {
    if (!end) return typed ? "I can't read that deadline." : 'Pick a deadline to see my odds.';
    if (end <= now) return 'That time has passed.';
    const old = Session.taskEnd(state, t);
    if (extending && end <= old) return `It's already due ${fmtWhen(old, new Date(now))}. Pick something later.`;
    return extending ? '' : Tasks.retryProblem(state, t);
  };
  const offer = (end, now) => {
    const { range } = Tasks.replanBet(state, t, prog, end, now, { extending });
    return Tasks.replanBet(state, t, prog, end, now, { extending, stake: range && range[level] });
  };
  const draw = () => {
    const now = Date.now(),
      end = whenEnd(picked, typed, now);
    let bad = problem(end, now);
    const { bet, range } = bad ? {} : offer(end, now);
    if (!bad && !bet) bad = Tasks.NO_COINS;
    $d('.rp-prog').innerHTML = progressChoice(prog);
    $d('.rp-when').innerHTML = whenChips(typed ? null : picked, allowSession);
    $d('.rp-odds').innerHTML = bad
      ? `<div class="betbox pending">${esc(bad)}</div>`
      : odds(bet, '', '', stakes(bet, extending)) +
        (range && range.max > range.min ? `<div class="rp-stake">${stakeBar(range, bet.size)}</div>` : '');
    $d('[data-act=ok]').disabled = !!bad;
  };

  const startAgain = (end, now) => {
    if (!end || end <= now) throw new Error('Pick a deadline in the future');
    const { bet } = offer(end, now);
    if (!bet) throw new Error(Tasks.NO_COINS);
    const lost = t.status === 'open' ? lose(t, 'continued', 'Your new bet is on.') : null;
    const session = picked === 'session' && !typed ? Session.active(state, now) : null;
    Tasks.retry(state, t, prog, end, now, { sessionId: session ? session.id : null, offered: bet });
    return lost;
  };
  const place = () => {
    const now = Date.now(),
      end = whenEnd(picked, typed, now);
    let lost = null;
    try {
      if (extending) Tasks.extend(state, t, prog, end, now);
      else lost = startAgain(end, now);
    } catch (err) {
      toast(err.message);
      return draw();
    }
    closeDialog();
    if (!lost) toast(extending ? `Extended.${cost ? ` −${coins(cost)} coins.` : ''}` : 'New bet placed, go.', 3500);
    setTab('bets');
    commit();
  };

  const actions = {
    prog(b) {
      prog = +b.dataset.v;
      draw();
    },
    when(b) {
      picked = b.dataset.v;
      typed = '';
      $d('#rp-text').value = '';
      draw();
    },
    stake(b) {
      level = b.dataset.v;
      draw();
    },
    ok: place,
  };
  dialog(
    head(title) +
      `<div class="muted">“${esc(t.title)}”. ${esc(why(cost))}</div>
      <div class="dlg-body"><div><div class="ask-h">How far did you get?</div><div class="grid-chips rp-prog"></div></div>
        <div><div class="ask-h">New deadline</div><div class="grid-chips rp-when"></div>${whenField()}</div>
        <div class="rp-odds" aria-live="polite"></div></div>
      <div class="actions"><m3e-button class="btn text" variant="text" size="small" data-act="close">Cancel</m3e-button>
        <m3e-button class="btn filled big" variant="filled" size="medium" data-act="ok">${extending ? (cost ? `Extend for ${coins(cost)}` : 'Extend') : 'Take the bet'}</m3e-button></div>`,
    {
      onAct: (act, b) => {
        if (actions[act]) actions[act](b);
      },
      onInput: (ev) => {
        if (ev.target.id !== 'rp-text') return;
        typed = ev.target.value.trim();
        draw();
      },
    },
  );
  draw();
}

// ---------- steps ----------
async function editSteps(t) {
  const start = Date.now(),
    due = Tasks.isDue(state, t, start),
    live = t.status === 'open' && !due;
  const open = Tasks.steps(state, t.id).filter((s) => s.status === 'open');
  const lastEnd = Math.max(0, ...open.map((s) => Session.taskEnd(state, s)));
  const note = live
    ? null
    : (due ? `This attempt is lost, it costs ${lossText(t)}. ` : '') + 'Its steps share one full stake.';
  let rows = open.map((s) => ({
    id: s.id,
    title: s.title,
    estimateMin: s.estimateMin,
    locked: Tasks.timeLocked(s, start),
    cost: Tasks.removalCost(state, [s], start),
  }));
  for (;;) {
    // a refused edit opens the editor again, as you left it
    const r = await stepEditor(t, {
      live: live ? () => Session.taskEnd(state, t) : null,
      rows,
      note,
      end: lastEnd > Date.now() ? lastEnd : null,
    });
    if (!r) return;
    const now = Date.now(),
      gone = open.filter((s) => !r.rows.some((x) => x.id === s.id));
    const cost = Tasks.removalCost(state, gone, now);
    if (cost && !(await askConfirm('Give up the removed steps?', 'Give up', `This costs ${coins(cost)} coins.`))) {
      rows = r.all;
      continue;
    }
    try {
      const end = live ? null : r.end();
      if (!live && r.rows.some((x) => !x.id) && !(end > now)) throw new Error('Pick a deadline in the future');
      let offered;
      if (t.status === 'open' && !live) {
        offered = Tasks.plan(state, t, r.rows, now, null, end);
        lose(t, 'continued', 'The new bets are on.');
      }
      Tasks.editSteps(state, t, r.rows, now, end, offered);
      toast(cost ? `Steps saved. −${coins(cost)} coins.` : 'Steps saved.');
    } catch (err) {
      toast(err.message, 4000);
      rows = r.all;
      if (t.status === 'open') continue;
    }
    break;
  }
  setTab('bets');
  commit();
}

// ---------- the rest ----------
function toggleTimer(t) {
  const now = Date.now();
  if (t.timer.since) {
    t.timer.spentMs += now - t.timer.since;
    t.timer.since = null;
  } else t.timer.since = now;
  commit();
}

const LOST_NOTE = 'You can repeat or split it from History.';

/** Before the deadline: a question first, because the bet could still be won. */
async function giveUp(t) {
  if (!(await askConfirm('Give up this bet?', 'Give up', `“${t.title}” costs you ${lossText(t)}.`))) return;
  if (t.status !== 'open') return;
  const shown = lose(t, 'gave up', LOST_NOTE);
  commit();
  await shown;
}

/** The plain answer to "Did you make it?", so no second question. */
async function fail(t) {
  if (t.status !== 'open') return;
  const shown = lose(t, 'failed', LOST_NOTE);
  commit();
  await shown;
}

function cancel(t) {
  if (!Tasks.isFree(state, t, Date.now())) {
    toast('Too late to cancel. Finish it or give up.');
    return renderAll();
  }
  t.status = 'cancelled';
  Tasks.reweigh(state, t.parentId);
  Cat.unlearn(state, t.learned);
  toast('Bet cancelled.');
  commit();
}

async function changeCategory(t) {
  const picked = await pickCategory('Move to category');
  if (!picked) return;
  const path = Tree.canonical(state.tree, picked);
  Tree.ensurePath(state.tree, path);
  Cat.unlearn(state, t.learned);
  t.learned = Cat.receipt(Cat.learn(state, t.title, path));
  t.path = path;
  toast(`Moved to ${Tree.label(path)}. I'll remember.`);
  commit();
}

async function menu(t) {
  const now = Date.now(),
    due = Tasks.isDue(state, t, now); // then "Failed" is on the card
  const act = await askMenu(
    t.title,
    [
      !due && ['spark', 'Spark this', 'bet on starting it now'],
      !due && [
        'extend',
        'Extend deadline',
        t.bet.stake ? `costs ${coins(Tasks.extendCost(t))} coins` : 'halves what it pays',
      ],
      due && ['split', 'Split', 'try again in steps'],
      ['recat', 'Change category', Tree.label(t.path)],
      Tasks.isFree(state, t, now) && ['cancel', 'Cancel bet', 'free in the first 5 minutes'],
      !due && ['giveup', 'Give up', `costs ${lossText(t)}`],
    ].filter(Boolean),
  );
  if (act) return onBetAction(act, t.id);
}

function toggleStep(t) {
  ui.openStep = ui.openStep === t.id ? null : t.id;
  renderAll();
}

const betActions = {
  timer: toggleTimer,
  done: finish,
  giveup: giveUp,
  failed: fail,
  extend: (t) => replan(t, 'extend'),
  continue: (t) => replan(t, 'continue'),
  repeat: (t) => replan(t, 'repeat'),
  spark: sparkTask,
  split: editSteps,
  'open-step': toggleStep,
  menu,
  cancel,
  recat: changeCategory,
};

/** act: the data-act of a button that belongs to the bet with this id. The result can be awaited. */
export function onBetAction(act, id) {
  return betActions[act](Tasks.byId(state, id));
}
