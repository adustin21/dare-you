/* The drawings: badges for a won or lost bet, and one small picture per empty screen. They take their colours from CSS. */
import { signed } from './html.js';
import { icon } from './icons.js';

/** A round M3 Expressive shape with soft lobes, in a 100×100 box. depth: how far the lobes go in, 0 to 1. */
function lobes(count, depth) {
  const points = Array.from({ length: 120 }, (_, i) => {
    const a = (i / 120) * 2 * Math.PI,
      r = 49 * (1 - depth * (0.5 - 0.5 * Math.cos(count * a)));
    return `${(50 + r * Math.sin(a)).toFixed(1)},${(50 - r * Math.cos(a)).toFixed(1)}`;
  });
  return `<svg class="shape" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M${points.join('L')}Z"/></svg>`;
}

const COOKIE = lobes(12, 0.12);
const CLOVER = lobes(4, 0.24);

/** How a bet ended, with its points. Won and lost differ in shape and mark, not only in colour. */
export const badge = (won, delta) =>
  `<span class="badge ${won ? 'won' : 'lost'}">${won ? COOKIE : CLOVER}${icon(won ? 'check' : 'close')}<b>${signed(delta)}</b></span>`;

/** Picture for an empty screen. name: an icon. */
export const spot = (name) => `<div class="spot">${COOKIE}${icon(name)}</div>`;
