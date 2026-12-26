/* The moments of the game: a bet locks in, coins are won or lost. */
import * as Stakes from '../logic/stakes.js';
import { $, $$, el } from './dom.js';
import { bits } from './big-moment.js';
import { CLIPS, outcomeArt } from './graphics.js';
import { button, coins, esc, signed } from './html.js';
import { showMetal } from './metal-screen.js';

const ROLL_MS = 600; // the balance counts to its new value
const HOLD_MS = 1600; // and stays coloured this long
const RESULT_MS = 3500; // the result screen closes by itself
const DOUBLE_MS = 450; // a second tap on Done must not close it
const TAP_MS = 300; // a longer press only pauses it
const LEAVE_MS = 300;
const GHOST_MS = 700; // the settled card is gone by then

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Call after drawing: the cards of these bets land. The next redraw drops the class, so it never plays twice. */
export function lockIn(ids) {
  for (const card of $$('#view-bets .card')) card.classList.toggle('locked', ids.includes(card.dataset.id));
}

/** A card you have just drawn, in its pack. */
export function land(id) {
  const tile = $(`.tile[data-ref="${id}"]`);
  if (!tile) return;
  tile.scrollIntoView({ block: 'center' });
  tile.classList.add('landed');
}

let result = null; // the result screen that is open: { draw }

export const resultOpen = () => !!$('dialog.result, dialog.pull'); // also while it fades

/** Draw now, or as soon as the result screen closes: until then the settled card keeps its place behind it. */
export function afterResult(draw) {
  if (result) result.draw = draw;
  else draw();
}

const cards = () => $$('#view-bets .card[data-id]');
const cardOf = (t) => {
  const b = $$('#view-bets:not([hidden]) [data-act]').find((x) => [x.dataset.id, x.dataset.ref].includes(t.id));
  return b ? b.closest('.card') : null;
};

/** Draw, fade out the old card where it was, and let the cards that moved slide from where they were. */
function settle(card, draw) {
  if (card && card.isConnected && !calm()) {
    const box = card.getBoundingClientRect(),
      ghost = card.cloneNode(true);
    ghost.classList.remove('locked', 'slid');
    ghost.classList.add('ghost');
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    for (const side of ['left', 'top', 'width']) ghost.style[side] = box[side] + 'px';
    document.body.append(ghost);
    setTimeout(() => ghost.remove(), GHOST_MS);
  }
  const before = new Map(cards().map((c) => [c.dataset.id, c.getBoundingClientRect().top]));
  draw();
  for (const next of cards()) {
    const from = before.get(next.dataset.id) - next.getBoundingClientRect().top;
    if (!from) continue; // it stayed, or it is new (NaN)
    next.style.setProperty('--from', `${from}px`);
    next.classList.add('slid');
  }
  const empty = $('#view-bets .empty');
  if (empty) empty.classList.add('arrives');
}

const WAVE_PX = 40; // the library's wavelength
const WAVE_SHARE = 0.45; // speed of the waves next to the end that grows
/**
 * A countdown on a bar with dir="rtl": the used time (0 to 1) grows in from the right, and the time left shrinks towards
 * the stop on the left. The library draws the wave from its left end, which is the one that grows here and would carry
 * the waves along: so they are held back, to follow it slower.
 */
function showUsed(bar, used) {
  bar.value = Math.min(1, Math.max(0, used)) * 100;
  const wave = bar.shadowRoot?.querySelector('.wave-path'); // inside the library: without it the wave keeps its speed
  const back = ((1 - WAVE_SHARE) * bar.clientWidth * bar.value) / 100 / WAVE_PX; // in waves
  for (const a of wave ? wave.getAnimations() : []) {
    if (a.playState !== 'paused') a.pause();
    a.currentTime = (100 - back) * 1000; // one wave a second, to the left; 100: stay above zero
  }
}

let moving = false;

/** Moves the bars of a running countdown every frame, until none can be seen. updateClocks starts it again. */
export function moveCountdowns() {
  if (moving) return;
  const step = () => {
    const bars = $$('[data-count]').filter((b) => b.clientWidth);
    moving = bars.length > 0;
    if (!moving) return;
    for (const bar of bars) {
      const start = +bar.dataset.start,
        end = +bar.dataset.end;
      showUsed(bar, (Date.now() - start) / (end - start));
    }
    requestAnimationFrame(step);
  };
  step();
}

/** Counts down on the bar, but not while a finger is on the screen or the page is hidden. */
function countdown(screen, bar, onEnd) {
  const opened = performance.now();
  let left = RESULT_MS,
    last = opened,
    pressed = 0,
    frame;
  const tick = (now) => {
    if (!pressed) left -= Math.min(100, Math.max(0, now - last)); // a hidden page draws no frames
    last = now;
    showUsed(bar, 1 - left / RESULT_MS);
    if (left <= 0) return onEnd();
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  let held = 0;
  const release = () => {
    if (pressed) held = performance.now() - pressed;
    pressed = 0;
  };
  screen.addEventListener('pointerdown', () => {
    pressed = performance.now();
  });
  screen.addEventListener('pointerup', release);
  screen.addEventListener('pointercancel', release);
  screen.addEventListener('contextmenu', (ev) => ev.preventDefault()); // a long press on Android
  screen.addEventListener('click', (ev) => {
    if (ev.detail && (held > TAP_MS || performance.now() - opened < DOUBLE_MS)) return; // the end of a pause; a click from the keyboard has no detail
    onEnd();
  });
  screen.addEventListener('keydown', (ev) => {
    if (ev.repeat || (ev.key !== 'Enter' && ev.key !== ' ')) return; // repeat: still held from pressing Done
    ev.preventDefault();
    onEnd();
  });
  return () => cancelAnimationFrame(frame);
}

/** Where the coins went. back: the stake that is free again. */
function coinsLine(won, delta, back, times, metal) {
  const some = Math.round(back) > 0; // a loss gives back the part that was done
  if (!won && !delta) return some ? `Your ${coins(back, metal)} locked coins are back.` : '';
  // a hair less, so that halves don't round up on both sides
  if (!won && some) return `The other ${coins(back - 1e-6, metal)} locked coins are back.`;
  if (!won) return `The ${coins(-delta, metal)} locked coins are gone.`;
  const sum = back ? `Your ${coins(back, metal)} locked coins are back too.` : '';
  return times > 1 ? `${sum}</p><p class="surprise">Surprise: winnings ×${times}` : sum;
}

/**
 * A full screen with how a bet ended. It opens from the button you pressed and closes by itself; a tap closes it sooner.
 * Then the settled card fades and the list closes the gap. text: { head, note, back }, back: the stake that is free again.
 * Call before drawing, while the card is still on the page. Resolves when the screen has closed.
 */
export function showOutcome(t, delta, { head, note, back = 0 }) {
  const won = t.status === 'won',
    card = cardOf(t),
    metal = shown?.metal; // still the one the bet was made in: a new one has its own screen after this
  const screen = document.createElement('dialog');
  screen.className = `result ${won ? 'won' : 'lost'}`;
  screen.setAttribute('aria-labelledby', 'result-v result-h');
  screen.innerHTML = `<div class="result-b">${won ? bits() : ''}${outcomeArt(won)}
      <div class="result-t"><span id="result-v" class="pull-tag">${esc(head)}</span><h2 id="result-h">${signed(delta, metal)}</h2>
        <p><b>${esc(t.title)}</b>${note ? `<br>${esc(note)}` : ''}</p><p>${coinsLine(won, delta, back, t.surprise, metal)}</p></div></div>
    <div class="result-f"><m3e-linear-progress-indicator variant="${won ? 'wavy' : 'flat'}" dir="rtl" value="0" aria-hidden="true"></m3e-linear-progress-indicator>
      ${button('text', '', 'Continue')}</div>`;
  document.body.append(screen);
  screen.showModal();

  const from = card && ($$('[data-act=done]').find((b) => card.contains(b) && b.dataset.id === t.id) || card);
  const box = from && from.getBoundingClientRect();
  const x = box ? box.left + box.width / 2 : innerWidth / 2,
    y = box ? Math.min(innerHeight, box.top + box.height / 2) : innerHeight / 2;
  const vars = { ...CLIPS, '--x': `${x}px`, '--y': `${y}px` };
  for (const [name, value] of Object.entries(vars)) screen.style.setProperty(name, value);

  return new Promise((resolve) => {
    const mine = { draw: null };
    result = mine;
    const close = () => {
      if (result !== mine) return;
      stop();
      result = null;
      if (mine.draw) settle(card, mine.draw);
      screen.classList.add('over');
      setTimeout(() => {
        screen.close();
        screen.remove();
        metalShown.then(resolve); // this bet may have brought you to the next metal
      }, LEAVE_MS);
    };
    const stop = countdown(screen, screen.querySelector('m3e-linear-progress-indicator'), close);
    screen.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      close();
    });
  });
}

let shown = null; // { state, to, metal, all } on the page
let frame, timer;
let metalShown = Promise.resolve(); // until the screen for a new metal is closed

/**
 * The balance in the header. A change in the same state counts up or down; other data (an import, a reset) just appears.
 * Reaching the next metal opens its screen.
 */
export function showCoins(state) {
  const to = Stakes.balance(state),
    locked = Stakes.locked(state),
    metal = Stakes.tier(state),
    before = shown;
  el.locked.textContent = locked ? `${coins(locked)} locked` : '';
  el.coin.dataset.metal = metal.name;
  if (before && before.state === state && before.to === to && before.metal === metal) return; // also lets a running count finish
  shown = { state, to, metal, all: state.user.coins };
  cancelAnimationFrame(frame);
  clearTimeout(timer);
  el.coins.classList.remove('up');
  const same = before && before.state === state && before.metal === metal;
  if (before && before.state === state && before.metal !== metal)
    metalShown = showMetal(before.metal, metal, state.user.coins, el.coin.getBoundingClientRect());
  if (!same || calm()) {
    el.coins.textContent = coins(to);
    return;
  }
  if (state.user.coins > before.all) {
    // won, not only unlocked
    void el.coins.offsetWidth; // restarts the animation when two changes follow each other
    el.coins.classList.add('up');
  }
  const start = performance.now();
  const step = (now) => {
    const x = Math.min(1, Math.max(0, (now - start) / ROLL_MS));
    el.coins.textContent = coins(before.to + (to - before.to) * (1 - (1 - x) ** 3));
    if (x < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  timer = setTimeout(() => {
    el.coins.textContent = coins(to); // in case the page was hidden and no frame ran
    el.coins.classList.remove('up');
  }, HOLD_MS);
}
