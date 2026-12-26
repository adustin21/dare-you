/* What you can do with cards: draw one, look at one, trade spare ones for one you don't have, change the pack. */
import * as Cards from '../logic/cards.js';
import * as Stakes from '../logic/stakes.js';
import { loadCard } from './card-files.js';
import { showDraw } from './card-reveal.js';
import { dialog, head } from './dialogs.js';
import { toast } from './dom.js';
import { button, esc } from './html.js';
import { land } from './motion.js';
import { commit } from './render.js';
import { save, state, ui } from './state.js';
import { nameOf, picture } from './view-cards.js';

/** Do it, or say why not. */
function attempt(change) {
  try {
    return change();
  } catch (err) {
    toast(err.message);
    return null;
  }
}

/** The card is already yours and saved; the page behind changes when the screen closes. */
async function reveal(c, from, traded) {
  save();
  const n = Cards.count(state, c.id);
  await showDraw(c, from, {
    fresh: n === 1,
    label: traded ? 'Traded' : n === 1 ? 'New' : `You have ${n}`,
    note: Cards.canTrade(state, c.pack) ? `You have ${Cards.TRADE} spare cards to trade for a new one.` : '',
  });
  commit();
  land(c.id);
}

function draw(b) {
  const c = attempt(() => Stakes.buyCard(state, Cards.packById(b.dataset.ref)));
  if (c) reveal(c, b.getBoundingClientRect());
}

function trade(b) {
  const c = attempt(() => Cards.trade(state, Cards.packById(b.dataset.ref)));
  if (c) reveal(c, b.getBoundingClientRect(), true);
}

async function show(b) {
  const c = Cards.byId(b.dataset.ref),
    n = Cards.count(state, c.id),
    about = (await loadCard(c.file))?.about || '';
  dialog(
    head(nameOf(c)) +
      `<div class="dlg-body card-body">${picture(c.file)}<div><b>You have ${n === 1 ? 'one' : n}.</b><p class="card-about">${esc(about)}</p></div></div>
      <div class="actions">${button('filled big', 'data-act="close"', 'OK')}</div>`,
    {},
  );
}

function choosePack(b) {
  ui.pack = b.dataset.ref;
  commit();
}

/** Keys are the data-act of the buttons; data-ref is the id of a pack, or of a card you have. */
export const cardActions = { card: show, 'card-draw': draw, 'card-trade': trade, pack: choosePack };
