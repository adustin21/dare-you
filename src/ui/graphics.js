/* The drawings: badges for a won or lost bet, and one small picture per empty screen. They take their colours from CSS. */
import { signed } from './html.js';
import { icon } from './icons.js';

/** 120 points of an outline around 0,0, clockwise from the top. radius: how far out it is at an angle, 1 is the edge. */
const outline = (radius) =>
  Array.from({ length: 120 }, (_, i) => {
    const a = (i / 120) * 2 * Math.PI,
      r = radius(a);
    return [r * Math.sin(a), -r * Math.cos(a)];
  });
/** A round M3 Expressive shape with soft lobes. depth: how far the lobes go in, 0 to 1. */
const lobed = (count, depth) => outline((a) => 1 - depth * (0.5 - 0.5 * Math.cos(count * a)));

function lobes(count, depth) {
  const points = lobed(count, depth).map(([x, y]) => `${(50 + 49 * x).toFixed(1)},${(50 + 49 * y).toFixed(1)}`);
  return `<svg class="shape" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M${points.join('L')}Z"/></svg>`;
}

/**
 * The same shapes for clip-path. They all have 120 points, so CSS can turn any of them into any other.
 * tall: the height of the box divided by its width, to keep round shapes round in it.
 */
const polygon = (points, tall = 1) =>
  `polygon(${points.map(([x, y]) => `${(50 + 50 * x).toFixed(1)}% ${(50 + (50 * y) / tall).toFixed(1)}%`).join()})`;
const CARD_TALL = 336 / 240;
/** Almost a rectangle with round corners, in a box of a card's proportions. */
const CARD_OUTLINE = outline(
  (a) => (Math.abs(Math.sin(a)) ** 14 + Math.abs(Math.cos(a) / CARD_TALL) ** 14) ** (-1 / 14),
);

/** For the box of a card (in-card-*) and for square boxes. */
export const CLIPS = {
  '--circle': polygon(lobed(1, 0)),
  '--cookie': polygon(lobed(12, 0.12)),
  '--clover': polygon(lobed(4, 0.3)),
  '--burst': polygon(lobed(10, 0.34)),
  '--in-card-circle': polygon(lobed(1, 0), CARD_TALL),
  '--in-card-cookie': polygon(lobed(12, 0.12), CARD_TALL),
  '--in-card-clover': polygon(lobed(4, 0.3), CARD_TALL),
  '--in-card-burst': polygon(lobed(10, 0.34), CARD_TALL),
  '--in-card-card': polygon(CARD_OUTLINE, CARD_TALL),
};
/** A cookie around --cx, --cy that covers a whole screen at 150. size: its radius in vmax. */
export const cookieAt = (size) =>
  `polygon(${lobed(12, 0.12)
    .map((p) => p.map((v, i) => `calc(var(--c${'xy'[i]}) + ${(v * size).toFixed(1)}vmax)`).join(' '))
    .join()})`;

const COOKIE = lobes(12, 0.12);
const CLOVER = lobes(4, 0.24);

/** How a bet ended, with its points. Won and lost differ in shape and sign, not only in colour. */
export const badge = (won, delta) =>
  `<span class="badge ${won ? 'won' : 'lost'}">${won ? COOKIE : CLOVER}<b>${signed(delta)}</b></span>`;

/** Picture for an empty screen. name: an icon. */
export const spot = (name) => `<div class="spot">${COOKIE}${icon(name)}</div>`;

/** Half of a coin seen from the front, broken along a zigzag. side: 0 is the left half, 1 the right one. */
function halfCoin(side) {
  const half = (r) => `M12 ${12 - r}A${r} ${r} 0 0 ${side} 12 ${12 + r}L13.4 15.2 10.6 11.8 13.5 8.6Z`;
  const rim = side ? 'M14 7.4A5 5 0 0 1 13.6 16.7' : 'M12 7A5 5 0 0 0 12 17';
  return `<g><path class="edge" d="${half(10)}"/><path class="face" d="${half(8)}"/><path class="rim" d="${rim}"/></g>`;
}
const brokenCoin = () =>
  `<svg class="coin-stack broken" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${halfCoin(0)}${halfCoin(1)}</svg>`;

/** The picture of the result screen: coins land on a turning shape, or one breaks. */
export const outcomeArt = (won) =>
  `<div class="result-art">${won ? COOKIE : CLOVER}${won ? coinStack : brokenCoin()}</div>`;

/** One coin of the stack: its edge, then its face. more: what is drawn on it. */
const coin = (x, y, more = '') =>
  `<g><path class="edge" d="M${x - 8.5} ${y}v3.4a8.5 3.3 0 0 0 17 0v-3.4z"/><ellipse class="face" cx="${x}" cy="${y}" rx="8.5" ry="3.3"/>${more}</g>`;
/** Coins in the metal you are playing with (see .coin-stack). */
export const coinStack = `<svg class="coin-stack" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${coin(12.5, 16.6)}${coin(11, 11.4)}${coin(12.5, 6.2, '<ellipse class="rim" cx="12.5" cy="6.2" rx="5.2" ry="1.7"/>')}</svg>`;
