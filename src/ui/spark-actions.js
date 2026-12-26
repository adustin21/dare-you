/* What you can do with a spark: set it up, watch the countdown, start, and try again. */
import * as Parser from '../logic/parser.js';
import * as Sparks from '../logic/sparks.js';
import * as Tasks from '../logic/tasks.js';
import { closeDialog, dialog, head } from './dialogs.js';
import { el, isTouch, toast } from './dom.js';
import { button, field, pct, stakes } from './html.js';
import { icon } from './icons.js';
import { moveCountdowns, showOutcome } from './motion.js';
import { commit, setTab } from './render.js';
import { save, state } from './state.js';
import { countdownScreen } from './view-sparks.js';

const DOUBLE_MS = 450; // a second tap on "Take the bet" must not press "I started"

const KEYBOARD_PX = 120; // the page grows at least this much when a system keyboard closes

const oddsLine = (b) => `<span class="p-badge for">${pct(b.p)}</span><span>${stakes(b)}</span>`;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'back'];
const keyButton = (k) =>
  k === 'back'
    ? button('big', 'data-act="key" data-v="back" aria-label="Delete"', icon('backspace'))
    : button('big', `data-act="key" data-v="${k}"`, k);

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
  const $d = (q) => el.dlg.querySelector(q);
  const ready = () => !!s.title && Sparks.validWindow(s.windowMin);
  const draw = () => {
    const shown = (typedTime ? digits : Sparks.toDigits(s.windowMin)).padStart(4, '0');
    $d('.sp-time b').textContent = `${shown.slice(0, -2)}m ${shown.slice(-2)}s`;
    $d('.sp-odds').innerHTML = Sparks.validWindow(s.windowMin)
      ? oddsLine(Sparks.offer(state, s.windowMin, s.comeback))
      : `Pick ${Sparks.RANGE}.`;
    $d('.sp-late').hidden = !late;
    $d('[data-act=ok]').disabled = !ready();
  };
  const key = (k) => {
    if (k === 'back') digits = (typedTime ? digits : Sparks.toDigits(s.windowMin)).slice(0, -1);
    else if (digits.length + k.length <= 4) digits = (digits + k).replace(/^0+/, '');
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
    time: (b) => b.focus(),
    submit: () => (ready() && !isTouch() ? place() : $d('.sp-time').focus()), // on a phone Enter goes on to the keypad
  };
  dialog(
    head(s.comeback ? 'Try again' : 'New spark') +
      `<form class="dlg-body sp-form">${field("I'll start", 'name="v" enterkeyhint="next"', s.title, 'Write the first lines')}
        <button type="button" class="tf sp-time" data-act="time"><span>within</span><b></b></button>
        <div class="sp-keys">${KEYS.map(keyButton).join('')}</div>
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
    if (ev.target === title || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (/^\d$/.test(ev.key)) key(ev.key);
    else if (ev.key === 'Backspace') key('back');
    else if (ev.key === 'Enter' && ev.target === time) ready() && place();
    else return;
    ev.preventDefault();
  };
  oneKeyboard(form, title);
  (s.title ? time : title).focus();
}

/** The title or the time is active. On a phone the keypad shows only for the time: the system keyboard needs its place. */
function oneKeyboard(form, title) {
  const update = () => (form.dataset.active = document.activeElement === title ? 'title' : 'time');
  // after the tap that caused it: the window changes size, and the tap would land on something else
  title.onfocus = title.onblur = () => setTimeout(update);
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
  moveCountdowns();
}

/** Returns whether it was open. */
export function closeCountdown() {
  if (!screen) return false;
  screen.close();
  screen.remove();
  screen = null;
  return true;
}

const HEAD = { done: 'You started. That was the hard part.', late: 'You never started.' };

/** Shows how it ended. Call before drawing. */
export function showSpark(x) {
  const note = x.status === 'won' ? 'Now keep going.' : x.comeback ? '' : 'A second try pays 50% more now.';
  return showOutcome(x, x.eloDelta, { head: HEAD[x.reason], note });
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
