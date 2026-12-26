/* The Cards tab: the packs, and drawing a card. Cards you don't have are not shown at all. State in, HTML out. */
import * as Cards from '../logic/cards.js';
import * as Stakes from '../logic/stakes.js';
import { card } from './card-files.js';
import { spot } from './graphics.js';
import { button, choiceBar, coins, esc, pct } from './html.js';

/** The picture of a file; an empty card until it is loaded. */
export function picture(file) {
  const c = card(file);
  return `<img class="art" ${c ? `src="${c.url}"` : ''} alt="" draggable="false">`;
}
export const nameOf = (c) => card(c.file)?.name || `No. ${c.no}`;

function tile(state, c) {
  const n = Cards.count(state, c.id),
    name = esc(nameOf(c));
  return `<button type="button" class="tile" data-act="card" data-ref="${c.id}" aria-label="${name}, you have ${n}">
      ${picture(c.file)}<span>${name}</span>${n > 1 ? `<i class="copies">×${n}</i>` : ''}</button>`;
}

function perkLine(state, pack) {
  const now = Cards.packPerk(state, pack),
    next = Cards.nextPerk(state, pack);
  return [
    now && `These cards add ${pct(now)} to every win.`,
    next && `${next.cards} different cards add ${pct(next.more)} to every win.`,
  ]
    .filter(Boolean)
    .join(' ');
}

const current = (id) => Cards.packById(id) || Cards.packs[0];

const mine = (state, pack) => pack.cards.filter((c) => Cards.count(state, c.id));

/** The files that cardsView shows, and the back for the next draw. */
export function cardFiles(state, packId) {
  const pack = current(packId);
  return [pack.back, ...mine(state, pack).map((c) => c.file)];
}

export function cardsView(state, packId) {
  const pack = current(packId),
    total = pack.cards.length,
    have = Cards.owned(state, pack),
    spares = Cards.spares(state, pack),
    can = Stakes.canBuyCard(state, pack);
  const packs =
    Cards.packs.length > 1
      ? choiceBar(
          'Packs',
          Cards.packs.map((p) => ({
            label: esc(p.name),
            attrs: `data-act="pack" data-ref="${p.id}"`,
            on: p === pack,
          })),
        )
      : '';
  const chance = `Every card has the same chance, 1 in ${total}. Right now ${pct(1 - have / total)} of draws give a card you don't have.`;
  const canTrade = Cards.canTrade(state, pack),
    trade =
      have < total
        ? `${Cards.TRADE} spare cards trade for a random one you don't have${spares ? `, you have ${spares}` : ''}.`
        : '';
  return `${packs}<h2>${esc(pack.name)} <span class="count">${have} of ${total}</span></h2>
    <article class="card draw"><div class="meta">${chance}</div><div class="meta">${perkLine(state, pack)} ${trade}</div>
      <div class="actions">${button('filled big', `data-act="card-draw" data-ref="${pack.id}" ${can ? '' : 'disabled'}`, `Draw a card for ${coins(pack.price)}`, 'star')}</div>
      ${can ? '' : `<div class="meta">You need ${coins(pack.price)} coins that aren't locked.</div>`}
      ${canTrade ? `<div class="actions">${button('big', `data-act="card-trade" data-ref="${pack.id}"`, `Trade ${Cards.TRADE} spares`)}</div>` : ''}</article>
    ${
      have
        ? `<div class="tiles">${mine(state, pack)
            .map((c) => tile(state, c))
            .join('')}</div>`
        : `<div class="empty">${spot('star')}Cards you draw show up here.</div>`
    }`;
}
