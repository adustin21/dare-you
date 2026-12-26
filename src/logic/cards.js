/*
 * Cards: coins buy a random one out of a pack, every card of the pack with the same chance.
 * packs.json lists the packs, written by scripts/packs.mjs: { id, name, price, back, cards: [{ id, file }] }. What is on
 * a card is only in its sealed file.
 * state.cards: { [card id]: how many you have }.
 */
import LIST from './packs.json' with { type: 'json' };

export const TRADE = 3; // spare cards for one of the same pack that you don't have
/** Extra winnings for this share of a pack. */
const PERKS = [
  { share: 1, more: 0.03 },
  { share: 1 / 2, more: 0.02 },
  { share: 1 / 4, more: 0.01 },
];

/** Every card also knows its pack and its number in it. */
export const packs = LIST.map((p) => {
  const pack = { ...p };
  pack.cards = p.cards.map((c, i) => ({ ...c, no: i + 1, pack }));
  return pack;
});
export const packById = (id) => packs.find((p) => p.id === id);
export const byId = (id) => packs.flatMap((p) => p.cards).find((c) => c.id === id);

export const count = (state, id) => state.cards[id] || 0;
export const owned = (state, pack) => pack.cards.filter((c) => count(state, c.id)).length;
export const spares = (state, pack) => pack.cards.reduce((sum, c) => sum + Math.max(0, count(state, c.id) - 1), 0);

const needed = (pack, perk) => Math.ceil(pack.cards.length * perk.share);
export const packPerk = (state, pack) => (PERKS.find((x) => owned(state, pack) >= needed(pack, x)) || { more: 0 }).more;
/** All packs together. */
export const perk = (state) => packs.reduce((sum, p) => sum + packPerk(state, p), 0);
/** The next step of a pack's perk: { cards, more }, or null with the full pack. */
export function nextPerk(state, pack) {
  const next = PERKS.findLast((x) => owned(state, pack) < needed(pack, x));
  return next ? { cards: needed(pack, next), more: next.more } : null;
}

const add = (state, id) => (state.cards[id] = count(state, id) + 1);

const pickFrom = (cards) => cards[Math.floor(Math.random() * cards.length)];

/** One random card. Paying for it is Stakes.buyCard. */
export function reveal(state, pack) {
  const card = pickFrom(pack.cards);
  add(state, card.id);
  return card;
}

export const canTrade = (state, pack) => spares(state, pack) >= TRADE && owned(state, pack) < pack.cards.length;
/** Swap spare cards for a random missing one. They come from the cards you have most of. */
export function trade(state, pack) {
  if (!canTrade(state, pack)) throw new Error(`A trade takes ${TRADE} spare cards and a card you don't have`);
  const card = pickFrom(pack.cards.filter((c) => !count(state, c.id)));
  for (let i = 0; i < TRADE; i++) {
    const most = pack.cards.reduce((a, b) => (count(state, b.id) > count(state, a.id) ? b : a));
    state.cards[most.id]--;
  }
  add(state, card.id);
  return card;
}
