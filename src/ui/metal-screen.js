/* You reached silver or gold: your old coins circle, crash together, and land as a stack of the new metal. */
import { footer, impact, many, playMoment, stars } from './big-moment.js';
import { coinStack } from './graphics.js';

const OLD_COINS = 10; // that many make one of the next metal

const oldCoin = (i) => `<i style="--turned:${(i * 360) / OLD_COINS}deg;--late:${i * 45}ms"></i>`;
const count = (bronze, metal) => `${Math.round(bronze / metal.per).toLocaleString('en-US')} ${metal.name}`;

/** before, now: metals from Stakes. all: everything you own, in bronze. from: the box it opens from. Resolves when closed. */
export function showMetal(before, now, all, from) {
  const { screen, closed } = playMoment(
    'metal',
    from,
    `<div class="pull-sky" aria-hidden="true">${stars()}</div>
    <div class="pull-wash" aria-hidden="true"></div>
    <div class="pull-stage" aria-hidden="true">${impact()}
      <div class="metal-old">${many(OLD_COINS, oldCoin)}</div>
      <div class="metal-new">${coinStack}</div></div>
    <div class="pull-text" role="status"><span class="pull-tag">${now.per / before.per} ${before.name} = 1 ${now.name}</span>
      <h2 id="pull-h">${now.name[0].toUpperCase() + now.name.slice(1)}!</h2>
      <p>Your ${count(all, before)} are now ${count(all, now)}. They are worth the same.</p><p>${now.change}</p></div>
    ${footer}`,
  );
  screen.style.setProperty('--metal', `var(--dy-color-${now.name})`);
  screen.style.setProperty('--old', `var(--dy-color-${before.name})`);
  return closed;
}
