/* The number pad for times and stakes, and choosing a stake on it. */
import * as Stakes from '../logic/stakes.js';
import { ask, dialog, head } from './dialogs.js';
import { el } from './dom.js';
import { button, coins, pct, stakeBar, stakes } from './html.js';
import { icon } from './icons.js';
import { state } from './state.js';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'back'];
const keyButton = (k) =>
  k === 'back'
    ? button('big', 'data-act="key" data-v="back" aria-label="Delete"', icon('backspace'))
    : button('big', `data-act="key" data-v="${k}"`, k);

export const keypad = () => `<div class="sp-keys">${KEYS.map(keyButton).join('')}</div>`;

/** The digits after pressing key k ("00" and "back" too). */
export function press(digits, k, max) {
  if (k === 'back') return digits.slice(0, -1);
  return digits.length + k.length <= max ? (digits + k).replace(/^0+/, '') : digits;
}
/** The pad key for a key of a real keyboard, or null. */
export const keyOf = (ev) => {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return null;
  return /^\d$/.test(ev.key) ? ev.key : ev.key === 'Backspace' ? 'back' : null;
};

// ---------- a stake ----------
export const STAKE_DIGITS = 7;
export const stakeOf = (digits) => +digits * Stakes.tier(state).per;
export const stakeDigits = (stake) => String(Math.round(stake / Stakes.tier(state).per));
/** Why this stake can't be chosen, or ''. */
export const stakeProblem = (range, stake) => {
  if (stake < range.min) return `The smallest stake is ${coins(range.min)}.`;
  return stake > range.max ? `You can stake up to ${coins(range.max)} here.` : '';
};

/** Resolves to a stake, or null. p: my odds. range: from Stakes.limits. price(stake): the bet with that stake. */
export function askStake({ p, range, now, price }) {
  let digits = stakeDigits(now),
    typed = false; // the first key replaces the number that was there
  const $d = (q) => el.dlg.querySelector(q);
  return ask((finish) => {
    const draw = () => {
      const stake = stakeOf(digits),
        problem = stakeProblem(range, stake);
      $d('.sp-time b').textContent = digits || '0';
      $d('.stake-bar').innerHTML = stakeBar(range, stake);
      $d('.sp-odds').innerHTML =
        problem ||
        `<span class="p-badge ${p < 0.5 ? 'against' : 'for'}">${pct(p)}</span><span>${stakes(price(stake))}</span>`;
      $d('[data-act=ok]').disabled = !!problem;
    };
    const key = (k) => {
      digits = press(typed || k === 'back' ? digits : '', k, STAKE_DIGITS);
      typed = true;
      draw();
    };
    const actions = {
      key: (b) => key(b.dataset.v),
      stake(b) {
        digits = stakeDigits(range[b.dataset.v]);
        typed = false;
        draw();
      },
      ok: () => finish(stakeOf(digits)),
      submit: () => stakeProblem(range, stakeOf(digits)) || finish(stakeOf(digits)),
    };
    dialog(
      head('Your stake') +
        `<form class="dlg-body sp-form" data-active="stake">
          <button type="submit" class="tf sp-time" data-for="stake"><span>coins</span><b></b></button>
          <div class="stake-bar"></div>${keypad()}</form>
        <div class="sp-odds" aria-live="polite"></div>
        <div class="actions">${button('text', 'data-act="close"', 'Cancel')}${button('filled big', 'data-act="ok"', 'Set stake')}</div>`,
      { onAct: (act, b) => actions[act](b), onDismiss: () => finish(null) },
    );
    draw();
    $d('form').onkeydown = (ev) => {
      const k = keyOf(ev);
      if (!k) return;
      ev.preventDefault();
      key(k);
    };
    $d('.sp-time').onclick = (ev) => ev.detail && ev.preventDefault(); // a tap on the number is not Enter
    $d('.sp-time').focus();
  });
}
