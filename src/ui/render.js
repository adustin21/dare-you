/* Puts the views on the page. Call commit() after every change to the state. */
import { fmtLeft } from '../logic/dates.js';
import * as Session from '../logic/session.js';
import { $$, el } from './dom.js';
import { loadCards } from './card-files.js';
import { icon } from './icons.js';
import { afterResult, showCoins } from './motion.js';
import { save, state, ui } from './state.js';
import { betsView } from './view-bets.js';
import { cardFiles, cardsView } from './view-cards.js';
import { sparksView } from './view-sparks.js';
import { historyView } from './view-history.js';
import { treeView } from './view-tree.js';

function sessionLabel(session, now) {
  if (!session) return `${icon('hourglass_top', 'icon')}Start session`;
  const end = Session.endTime(session);
  return `${icon('hourglass_top', 'icon')}<span><span data-left data-end="${end}">${fmtLeft(end - now)}</span> left</span>`;
}

function renderHeader(now) {
  const session = Session.active(state, now);
  showCoins(state);
  el.pill.classList.toggle('live', !!session);
  el.pill.innerHTML = sessionLabel(session, now);
}

/** The pictures are only fetched when you look at the tab, and only of the cards you have. */
function drawCards() {
  el.views.cards.innerHTML = cardsView(state, ui.pack);
  if (ui.tab !== 'cards') return;
  loadCards(cardFiles(state, ui.pack)).then((news) => news && drawCards());
}

export function renderAll() {
  const now = Date.now();
  afterResult(() => {
    renderHeader(Date.now()); // the balance counts when you can see it
    el.views.bets.innerHTML = betsView(state, Date.now(), ui);
    el.views.sparks.innerHTML = sparksView(state, Date.now());
  });
  el.views.history.innerHTML = historyView(state, new Date(now));
  drawCards();
  const tree = treeView(state, ui.closed);
  el.views.tree.innerHTML = tree;
  el.side.innerHTML = tree;
}

export function commit() {
  save();
  renderAll();
}

export function setTab(tab) {
  if (tab === 'tree' && matchMedia('(min-width: 1000px)').matches) tab = 'bets'; // the tree is always there at the side
  ui.tab = tab;
  for (const b of $$('.tabs button')) {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  for (const [name, view] of Object.entries(el.views)) view.hidden = name !== tab;
  if (tab === 'cards') drawCards();
}
