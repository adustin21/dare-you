/*
 * What the drawing of a card and the change of metal share: a full screen that plays by itself. The timing is in
 * cards.css; without animations (reduced motion, or a skip) the same page is simply the finished picture.
 */
import { CLIPS, cookieAt } from './graphics.js';
import { button } from './html.js';

const BITS = 14,
  LEAVE_MS = 300;
const SHAPES = ['circle', 'cookie', 'clover', 'burst'];
export const between = (a, b) => a + Math.random() * (b - a);
export const many = (n, html) => Array.from({ length: n }, (_, i) => html(i)).join('');

const dots = (n) => `<path d="${many(n, () => `M${between(0, 100).toFixed(1)} ${between(0, 100).toFixed(1)}h0`)}"/>`;
/** Still stars, near and far. */
export const stars = () =>
  `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${dots(70)}${dots(25)}</svg>`;

/** One of the pieces that fly off. */
function bit(i) {
  const a = ((i + between(-0.3, 0.3)) / BITS) * 2 * Math.PI,
    far = between(34, 62);
  return `<i style="--dx:${(Math.sin(a) * far).toFixed(1)}vmin;--dy:${(-Math.cos(a) * far).toFixed(1)}vmin;--size:${between(10, 26).toFixed(0)}px;--spin:${between(-300, 300).toFixed(0)}deg;clip-path:var(--${SHAPES[i % SHAPES.length]})"></i>`;
}
export const bits = () => `<div class="pull-bits">${many(BITS, bit)}</div>`;
/** The shape that stays in the middle, and what the hit sends out from there. */
export const impact = () =>
  `<i class="pull-halo"></i><i class="pull-ring"></i><i class="pull-ring"></i><i class="pull-ring"></i>${bits()}`;

export const footer = `<div class="pull-f"><span class="pull-skip" aria-hidden="true">Tap to skip</span>${button('filled big', 'data-act="close"', 'Continue')}</div>`;

/**
 * cls: extra classes. from: the box it opens from. html: with a .pull-stage, an #pull-h and the footer.
 * A tap skips to the end, Continue closes. Returns { screen, closed }, closed being a promise.
 */
export function playMoment(cls, from, html) {
  const screen = document.createElement('dialog');
  screen.className = `pull ${cls}`;
  screen.setAttribute('aria-labelledby', 'pull-h');
  screen.innerHTML = html;
  const vars = {
    ...CLIPS,
    '--x': `${from.left + from.width / 2}px`,
    '--y': `${from.top + from.height / 2}px`,
    '--wash-from': cookieAt(0),
    '--wash-to': cookieAt(150),
  };
  for (const [name, value] of Object.entries(vars)) screen.style.setProperty(name, value);
  document.body.append(screen);
  screen.showModal();
  const stage = screen.querySelector('.pull-stage');
  screen.style.setProperty('--cx', `${stage.offsetLeft + stage.offsetWidth / 2}px`);
  screen.style.setProperty('--cy', `${stage.offsetTop + stage.offsetHeight / 2}px`);

  // what still moves at the end (the shape in the middle) never finishes
  const running = screen
    .getAnimations({ subtree: true })
    .filter((a) => a.effect.getComputedTiming().endTime < Infinity);
  let playing = true;
  Promise.allSettled(running.map((a) => a.finished)).then(() => {
    playing = false;
    screen.querySelector('[data-act=close]').focus({ preventScroll: true });
  });

  const closed = new Promise((resolve) => {
    const close = () => {
      if (screen.classList.contains('over')) return;
      screen.classList.add('over');
      resolve();
      setTimeout(() => screen.close(), LEAVE_MS);
    };
    // the browser closes it by itself on a second Esc or back gesture in a row, whatever "cancel" says
    screen.addEventListener('close', () => {
      screen.remove();
      resolve();
    });
    const skip = () => running.forEach((a) => a.finish());
    screen.addEventListener('click', (ev) => {
      if (playing) skip();
      else if (ev.target.closest('[data-act=close]')) close();
    });
    screen.addEventListener('keydown', (ev) => {
      if (!playing || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      ev.preventDefault();
      if (!ev.repeat) skip();
    });
    screen.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      if (playing) skip();
      else close();
    });
  });
  return { screen, closed };
}
