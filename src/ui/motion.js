/* The moments of the game: a bet locks in, points are won or lost. */
import { $, $$, el } from './dom.js';
import { badge } from './graphics.js';

const ROLL_MS = 600; // the rating counts to its new value
const HOLD_MS = 1600; // and stays coloured this long; badges stay as long

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Call after drawing: the cards of these bets land. The next redraw drops the class, so it never plays twice. */
export function lockIn(ids) {
  for (const card of $$('#view-bets .card')) card.classList.toggle('locked', ids.includes(card.dataset.id));
}

/** Call before drawing, while the bet is still on the page: its badge appears there. The toast says the same in words. */
export function showOutcome(id, won, delta) {
  const button = $(`#view-bets:not([hidden]) [data-id="${id}"]`);
  const place = button && button.closest('.step, .card').getBoundingClientRect();
  const visible = place && place.bottom > 0 && place.top < innerHeight - el.dock.offsetHeight;
  const box = visible ? place : { left: 0, top: 0, width: innerWidth, height: innerHeight - el.dock.offsetHeight };
  const div = document.createElement('div');
  div.className = `moment ${won ? 'won' : visible ? 'lost' : ''}`;
  div.setAttribute('aria-hidden', 'true');
  div.innerHTML = badge(won, delta);
  for (const side of ['left', 'top', 'width', 'height']) div.style[side] = box[side] + 'px';
  for (const old of $$('.moment')) old.remove();
  document.body.append(div);
  setTimeout(() => div.classList.add('over'), HOLD_MS);
  setTimeout(() => div.remove(), HOLD_MS + 300);
}

let shown = null; // { state, elo } on the page
let frame, timer;

/** The rating in the header. A change in the same state counts up or down; other data (an import, a reset) just appears. */
export function showElo(state) {
  const to = Math.round(state.user.elo),
    before = shown;
  if (before && before.state === state && before.elo === to) return; // also lets a running count finish
  shown = { state, elo: to };
  cancelAnimationFrame(frame);
  clearTimeout(timer);
  el.elo.classList.remove('up', 'down');
  if (!before || before.state !== state || calm()) {
    el.elo.textContent = to;
    return;
  }
  void el.elo.offsetWidth; // restarts the animation when two changes follow each other
  el.elo.classList.add(to > before.elo ? 'up' : 'down');
  const start = performance.now();
  const step = (now) => {
    const x = Math.min(1, Math.max(0, (now - start) / ROLL_MS));
    el.elo.textContent = Math.round(before.elo + (to - before.elo) * (1 - (1 - x) ** 3));
    if (x < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  timer = setTimeout(() => {
    el.elo.textContent = to; // in case the page was hidden and no frame ran
    el.elo.classList.remove('up', 'down');
  }, HOLD_MS);
}
