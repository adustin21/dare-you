/* The moments of the game: a bet locks in, points are won or lost. */
import { $, $$, el } from './dom.js';
import { badge } from './graphics.js';

const ROLL_MS = 600; // the rating counts to its new value
const HOLD_MS = 1600; // and stays coloured this long; badges stay as long
const LEAVE_MS = 300;

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Call after drawing: the cards of these bets land. The next redraw drops the class, so it never plays twice. */
export function lockIn(ids) {
  for (const card of $$('#view-bets .card')) card.classList.toggle('locked', ids.includes(card.dataset.id));
}

/**
 * The page blurs, the bet's card stays in front of it with the badge on top, then both leave. A tap skips it.
 * Call before drawing, while the card is still on the page. Resolves when it is over. The toast says the same in words.
 */
export function showOutcome(t, delta) {
  const won = t.status === 'won',
    room = innerHeight - el.dock.offsetHeight;
  const button = $(`#view-bets:not([hidden]) [data-id="${t.id}"]`);
  const card = button && button.closest('.card'),
    box = card && card.getBoundingClientRect();
  const visible = box && box.bottom > 80 && box.top < room;
  const div = document.createElement('div');
  div.className = `moment ${won ? 'won' : 'lost'}`;
  div.setAttribute('aria-hidden', 'true');
  div.innerHTML = badge(won, delta);
  const middle = visible ? (Math.max(box.top, 80) + Math.min(box.bottom, room)) / 2 : innerHeight / 2;
  div.style.setProperty('--middle', `${Math.max(180, Math.min(middle, room - 210))}px`); // clear of the header and the toast
  if (visible) {
    const copy = card.cloneNode(true);
    copy.inert = true;
    for (const side of ['left', 'top', 'width']) copy.style[side] = box[side] + 'px';
    div.prepend(copy);
  }
  for (const old of $$('.moment')) old.click();
  document.body.append(div);
  return new Promise((resolve) => {
    const leave = () => {
      clearTimeout(timer);
      div.classList.add('over');
      setTimeout(() => {
        div.remove();
        resolve();
      }, LEAVE_MS);
    };
    const timer = setTimeout(leave, HOLD_MS);
    div.addEventListener('click', leave, { once: true });
  });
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
