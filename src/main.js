/* Entry point: connects the page to the actions and starts the clocks. */
import '@m3e/web/button';
import '@m3e/web/button-group';
import '@m3e/web/progress-indicator';
import '@m3e/web/switch';
import * as Session from './logic/session.js';
import * as Abstain from './logic/abstain.js';
import * as Sparks from './logic/sparks.js';
import { abstainActions } from './ui/abstain-actions.js';
import { cardActions } from './ui/card-actions.js';
import { openCountdown, sparkActions } from './ui/spark-actions.js';
import { onBetAction } from './ui/bet-actions.js';
import { addRootCategory, openCategory, openTreeHelp } from './ui/category-actions.js';
import { renderComposer, setText, watchComposer } from './ui/composer.js';
import { chooseImport, exportData, resetData, toggleSurprise, watchData } from './ui/data-actions.js';
import { $, $$, el } from './ui/dom.js';
import { coinStack } from './ui/graphics.js';
import { readPath } from './ui/html.js';
import { icon } from './ui/icons.js';
import { watchLayout } from './ui/layout.js';
import { renderAll, setTab } from './ui/render.js';
import { exportCategories, openSuggestions } from './ui/suggest-actions.js';
import { checkDeadlines, onSessionButton, updateClocks } from './ui/session-actions.js';
import { save, state, ui } from './ui/state.js';
import { watchForUpdates } from './ui/updates.js';
import { wizard } from './ui/wizard.js';

/** Buttons in the views that don't belong to a bet. */
const pageActions = {
  example(b) {
    el.input.focus();
    setText(b.textContent.trim());
  },
  'node-menu': (b) => openCategory(readPath(b.dataset.path)),
  'add-root': addRootCategory,
  'tree-help': openTreeHelp,
  wizard,
  export: exportData,
  import: chooseImport,
  'export-categories': exportCategories,
  reset: resetData,
  surprise: toggleSurprise,
  ...sparkActions,
  ...abstainActions,
  ...cardActions,
};

function onMainClick(ev) {
  const b = ev.target.closest('[data-act]');
  if (!b) return;
  ev.preventDefault();
  const { act, id } = b.dataset;
  if (id) onBetAction(act, id);
  else pageActions[act](b);
}

/** Remember what is folded, so drawing the views again keeps it. */
function onToggle({ target: d }) {
  const { done, node } = d.dataset;
  if (done) ui.openDone[d.open ? 'add' : 'delete'](done);
  if (node) ui.closed[d.open ? 'delete' : 'add'](node);
}

function drawIcons() {
  el.clear.innerHTML = icon('close');
  el.paste.innerHTML = icon('content_paste');
  el.coin.innerHTML = coinStack;
  for (const b of $$('.tabs button')) {
    const name = b.dataset.icon,
      filled = name === 'history' ? name : name + '-fill';
    b.insertAdjacentHTML('afterbegin', `<span class="ind">${icon(name)}${icon(filled)}</span>`);
  }
}

function watchPage() {
  el.main.addEventListener('click', onMainClick);
  el.main.addEventListener('toggle', onToggle, true);
  el.pill.addEventListener('click', onSessionButton);
  el.paste.addEventListener('click', openSuggestions);
  for (const b of $$('.tabs button')) b.addEventListener('click', () => setTab(b.dataset.tab));
  const top = $('.top');
  window.addEventListener('scroll', () => top.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
}

watchComposer();
watchPage();
watchData();
watchLayout();
drawIcons();

for (const { tick } of [Session, Sparks, Abstain]) tick(state, Date.now());
save();
setTab(Sparks.current(state) ? 'sparks' : 'bets');
renderAll();
renderComposer();
openCountdown(); // still running from before
setInterval(updateClocks, 1000);
setInterval(checkDeadlines, 15000);
watchForUpdates();
if (!state.tree.children.length && !state.onboarded) wizard();
