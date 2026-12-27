/* What you can do with a spark: set it up, watch the countdown, start, and try again. */
import * as Parser from '../logic/parser.js';
import * as Sparks from '../logic/sparks.js';
import * as Tasks from '../logic/tasks.js';
import { closeDialog, dialog, head } from './dialogs.js';
import { el, isTouch, toast } from './dom.js';
import { button, field, pct, stakes } from './html.js';
import { STAKE_DIGITS, keyOf, keypad, press, stakeDigits, stakeOf, stakeProblem } from './keypad.js';
import { moveCountdowns, showOutcome } from './motion.js';
import { commit, setTab } from './render.js';
import { save, state } from './state.js';
import { countdownScreen } from './view-sparks.js';
import { keepAwake, letSleep } from './wake-lock.js';

const DOUBLE_MS = 450; // a second tap on "Take the bet" must not press "I started"

const KEYBOARD_PX = 120; // the page grows at least this much when a system keyboard closes

const oddsLine = (b) => `<span class="p-badge for">${pct(b.p)}</span><span>${stakes(b)}</span>`;

/** spec: { title?, taskId?, windowMin?, comeback? } */
export function newSpark(spec = {}) {
  if (Sparks.current(state)) {
    setTab('sparks');
    return openCountdown();
  }
  const s = { windowMin: 0, ...spec, title: spec.title || '' };
  let late = false; // the extra for a second try has run out: say so, and show the real stakes
  const checkExtra = () => {
    if (!s.comeback || Sparks.comeback(state, Date.now())) return true;
    s.comeback = false;
    late = true;
    return false;
  };
  checkExtra();
  let digits = ''; // typed on the keypad; the first key replaces the time that was there
  let typedTime = false; // then a time in the title no longer changes it
  let coinDigits = null; // the stake typed on the keypad; until then the suggested one
  const $d = (q) => el.dlg.querySelector(q);
  /** The bet at this moment, or why there is none. */
  const offer = () => {
    if (!Sparks.validWindow(s.windowMin)) return { problem: `Pick ${Sparks.RANGE}.` };
    s.stake = coinDigits == null ? null : stakeOf(coinDigits);
    const { bet, range } = Sparks.offer(state, s.windowMin, s);
    if (!bet) return { problem: Tasks.NO_COINS };
    return { bet, range, problem: s.stake == null || range.house ? '' : stakeProblem(range, s.stake) };
  };
  const ready = () => !!s.title && !offer().problem;
  const draw = () => {
    const shown = (typedTime ? digits : Sparks.toDigits(s.windowMin)).padStart(4, '0');
    $d('.sp-time b').textContent = `${shown.slice(0, -2)}m ${shown.slice(-2)}s`;
    const { bet, problem } = offer();
    $d('.sp-odds').innerHTML = problem || oddsLine(bet);
    // before there is a time, the usual one
    const usual = bet || Sparks.offer(state, 5, s).bet;
    $d('.sp-stake b').textContent = coinDigits != null ? coinDigits || '0' : stakeDigits(usual ? usual.stake : 0);
    $d('.sp-late').hidden = !late;
    $d('[data-act=ok]').disabled = !ready();
  };
  const key = (k) => {
    if ($d('form').dataset.active === 'stake') {
      const old = coinDigits ?? (k === 'back' ? $d('.sp-stake b').textContent : '');
      coinDigits = press(old, k, STAKE_DIGITS);
      return draw();
    }
    digits = press(typedTime || k !== 'back' ? digits : Sparks.toDigits(s.windowMin), k, 4);
    typedTime = true;
    s.windowMin = Sparks.fromDigits(digits);
    draw();
  };
  const place = () => {
    if (!checkExtra()) return draw();
    try {
      Sparks.create(state, s, Date.now());
    } catch (err) {
      return toast(err.message);
    }
    closeDialog();
    setTab('sparks');
    commit();
    window.scrollTo(0, 0);
    openCountdown();
  };
  const actions = {
    key: (b) => key(b.dataset.v),
    ok: place,
    pad: (b) => b.focus(),
    submit: () => (ready() && !isTouch() ? place() : $d('.sp-time').focus()), // on a phone Enter goes on to the keypad
  };
  dialog(
    head(s.comeback ? 'Try again' : 'New spark') +
      `<form class="dlg-body sp-form">${field("I'll start", 'name="v" enterkeyhint="next"', s.title, 'Write the first lines')}
        <div class="sp-pair"><button type="button" class="tf sp-time" data-act="pad" data-for="time"><span>within</span><b></b></button>
          <button type="button" class="tf sp-time sp-stake" data-act="pad" data-for="stake"><span>stake</span><b></b></button></div>
        ${keypad()}
        <button type="submit" hidden></button></form>
      <div class="sp-late muted" role="status" hidden>The 50% extra has run out. These are the new stakes.</div>
      <div class="sp-odds" aria-live="polite"></div>
      <div class="actions">${button('text', 'data-act="close"', 'Cancel')}${button('filled big', 'data-act="ok"', 'Take the bet')}</div>`,
    {
      onAct: (act, b) => {
        if (actions[act]) actions[act](b);
      },
      onInput: ({ target }) => {
        if (target.name !== 'v') return;
        const read = Parser.parseStart(target.value);
        s.title = read.title;
        if (read.min && !typedTime) s.windowMin = read.min;
        draw();
      },
    },
  );
  draw();
  const form = $d('form'),
    title = $d('[name=v]'),
    time = $d('.sp-time');
  title.onchange = () => (title.value = s.title); // shows how it was read
  form.onkeydown = (ev) => {
    if (ev.target === title) return;
    const k = keyOf(ev);
    if (k) key(k);
    else if (ev.key === 'Enter' && ev.target.dataset.for) ready() && place();
    else return;
    ev.preventDefault();
  };
  oneKeyboard(form, title);
  (s.title ? time : title).focus();
  form.dataset.active = s.title ? 'time' : 'title'; // a page without focus gets no focus event, and would change under the first tap
}

/** The title, the time or the stake is active. On a phone the keypad shows only for the numbers: the system keyboard needs its place. */
function oneKeyboard(form, title) {
  let number = 'time'; // the one the keypad types into
  const update = () => {
    const now = document.activeElement;
    if (now && now.dataset.for) number = now.dataset.for;
    form.dataset.active = now === title ? 'title' : number;
  };
  // after the tap that caused it: the window changes size, and the tap would land on something else
  title.onfocus = title.onblur = () => setTimeout(update);
  for (const b of form.querySelectorAll('[data-for]')) b.onfocus = () => setTimeout(update);
  update();
  // closing the keyboard with the back gesture leaves the focus in the title
  const vv = window.visualViewport;
  let lowest = Infinity;
  const onResize = () => {
    if (!title.isConnected) return vv.removeEventListener('resize', onResize);
    lowest = Math.min(lowest, vv.height);
    if (!isTouch() || vv.height - lowest < KEYBOARD_PX) return;
    lowest = Infinity;
    title.blur();
  };
  if (vv) vv.addEventListener('resize', onResize);
}

export const sparkTask = (t) => newSpark({ title: t.title, taskId: t.id });

// ---------- the countdown ----------
let screen = null; // the full-screen countdown, while it is open

/** Shows the spark that is running on the whole screen. updateClocks in session-actions.js keeps it moving. */
export function openCountdown() {
  const x = Sparks.current(state);
  if (!x || screen) return;
  const opened = performance.now();
  screen = document.createElement('dialog');
  screen.className = 'result going';
  screen.autofocus = true; // not the button: a held Enter would press it
  screen.setAttribute('aria-label', 'Countdown');
  screen.innerHTML = countdownScreen(x, Date.now());
  screen.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b || (ev.detail && performance.now() - opened < DOUBLE_MS)) return;
    if (b.dataset.act === 'hide') closeCountdown();
    else sparkActions[b.dataset.act](b);
  });
  screen.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    closeCountdown();
  });
  document.body.append(screen);
  screen.showModal();
  keepAwake();
  moveCountdowns();
}

/** Returns whether it was open. */
export function closeCountdown() {
  if (!screen) return false;
  screen.close();
  screen.remove();
  screen = null;
  letSleep();
  return true;
}

const HEAD = { done: 'You started. That was the hard part.', late: 'You never started.' };

/** Shows how it ended. Call before drawing. */
export function showSpark(x) {
  const note = x.status === 'won' ? 'Now keep going.' : x.comeback ? '' : 'A second try pays 50% more now.';
  return showOutcome(x, x.delta, { head: HEAD[x.reason], note, back: x.bet.stake });
}

function start(b) {
  const x = Sparks.byId(state, b.dataset.ref);
  try {
    Sparks.start(state, x, Date.now());
  } catch (err) {
    return toast(err.message); // the next tick of the clock settles it
  }
  save();
  closeCountdown();
  showSpark(x);
  commit();
}

function cancel(b) {
  closeCountdown();
  try {
    Sparks.cancel(state, Sparks.byId(state, b.dataset.ref), Date.now());
  } catch (err) {
    toast(err.message);
  }
  commit();
}

function comeback(b) {
  const { title, taskId, windowMin } = Sparks.byId(state, b.dataset.ref);
  newSpark({ title, taskId, windowMin, comeback: true });
}

/** Keys are the data-act of the buttons; data-ref is the id. */
export const sparkActions = {
  'spark-new': () => newSpark(),
  'spark-task': (b) => sparkTask(Tasks.byId(state, b.dataset.ref)),
  'spark-open': openCountdown,
  'spark-start': start,
  'spark-cancel': cancel,
  'spark-comeback': comeback,
};
