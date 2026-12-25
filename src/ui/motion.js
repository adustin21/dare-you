/* The moments of the game: a bet locks in, points are won or lost. */
import { $, $$, el } from './dom.js';
import { badge } from './graphics.js';

const ROLL_MS = 600; // the rating counts to its new value
const HOLD_MS = 1600; // and stays coloured this long; badges stay as long
const LEAVE_MS = 300; // then the card and the blur fade; --md-sys-motion-default-effects is shorter
const BADGE = 200; // px, on a card with room for it
const BADGE_MIN = 96;
const HEADER = 72;
const TOAST = 88; // the toast and its gap, above the dock

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Call after drawing: the cards of these bets land. The next redraw drops the class, so it never plays twice. */
export function lockIn(ids) {
  for (const card of $$('#view-bets .card')) card.classList.toggle('locked', ids.includes(card.dataset.id));
}

let moment = null; // the one on screen: { draw, leave }

/** Draw the open bets now, or as soon as the moment on screen ends: until then its card keeps its place in the list. */
export function drawBets(draw) {
  if (moment) moment.draw = draw;
  else draw();
}

/** Draw, then let the cards that moved slide from where they were. An empty screen rises in. */
function slideInto(draw) {
  const cards = () => $$('#view-bets .card[data-id]');
  const before = new Map(cards().map((c) => [c.dataset.id, c.getBoundingClientRect().top]));
  draw();
  for (const card of cards()) {
    const from = before.get(card.dataset.id) - card.getBoundingClientRect().top;
    if (!from) continue; // it stayed, or it is new (NaN)
    card.style.setProperty('--from', `${from}px`);
    card.classList.add('slid');
  }
  const empty = $('#view-bets .empty');
  if (empty) empty.classList.add('arrives');
}

/** Where the badge goes: the middle of the part of the card you can see, no larger than fits inside it. */
function badgeSpot(box, room) {
  if (!box) return { x: innerWidth / 2, y: room / 2, size: BADGE };
  const top = Math.max(box.top, HEADER);
  let bottom = Math.min(box.bottom, room);
  if (room - TOAST - top >= BADGE_MIN + 16) bottom = Math.min(bottom, room - TOAST); // clear of the toast
  const size = Math.max(BADGE_MIN, Math.min(BADGE, bottom - top - 16, box.width - 16));
  return { x: box.left + box.width / 2, y: (top + bottom) / 2, size };
}

/**
 * The page blurs and the bet's card stays in front of it. A win springs out of the button you pressed, a loss grows on the
 * card and shakes it. Then the card fades and the list closes the gap. A tap skips it.
 * Call before drawing, while the card is still on the page. Resolves when it is over. The toast says the same in words.
 */
export function showOutcome(t, delta) {
  if (moment) moment.leave();
  const won = t.status === 'won',
    room = innerHeight - el.dock.offsetHeight;
  const buttons = $$('#view-bets:not([hidden]) [data-act]').filter((b) => b.dataset.id === t.id);
  const card = buttons.length ? buttons[0].closest('.card') : null,
    box = card && card.getBoundingClientRect();
  const visible = box && box.bottom > HEADER && box.top < room;
  const div = document.createElement('div');
  div.className = `moment ${won ? 'won' : 'lost'}`;
  div.setAttribute('aria-hidden', 'true');
  div.innerHTML = '<div class="scrim"></div>' + badge(won, delta);
  const { x, y, size } = badgeSpot(visible && box, room);
  const vars = { '--x': `${x}px`, '--y': `${y}px`, '--size': `${size}px` };
  const done = won && visible && buttons.find((b) => b.dataset.act === 'done');
  if (done) {
    const from = done.getBoundingClientRect();
    vars['--from-x'] = `${from.left + from.width / 2 - x}px`;
    vars['--from-y'] = `${from.top + from.height / 2 - y}px`;
  }
  for (const [name, value] of Object.entries(vars)) div.style.setProperty(name, value);
  if (visible) {
    const copy = card.cloneNode(true);
    copy.classList.remove('locked', 'slid');
    copy.inert = true;
    for (const side of ['left', 'top', 'width']) copy.style[side] = box[side] + 'px';
    div.firstChild.after(copy);
    card.style.visibility = 'hidden'; // the copy is in its place
  }
  document.body.append(div);
  return new Promise((resolve) => {
    const leave = () => {
      clearTimeout(timer);
      const { draw } = moment;
      moment = null;
      if (draw) slideInto(draw);
      else if (card) card.style.visibility = '';
      div.classList.add('over');
      setTimeout(() => {
        div.remove();
        resolve();
      }, LEAVE_MS);
    };
    const timer = setTimeout(leave, HOLD_MS);
    moment = { draw: null, leave };
    div.addEventListener('click', () => moment && moment.leave === leave && leave());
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
