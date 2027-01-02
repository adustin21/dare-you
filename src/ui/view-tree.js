/* The experience tree and the settings under it. State in, HTML out. */
import * as Cat from '../logic/categorizer.js';
import * as Dates from '../logic/dates.js';
import * as Tree from '../logic/tree.js';
import { spot } from './graphics.js';
import { dots, esc, pathAttr, pct } from './html.js';
import { icon } from './icons.js';

const TAGS_SHOWN = 6;

const nodeStats = (n, sh) =>
  dots([
    n.n ? `${n.n} · ${pct(n.wins / n.n)}` : 'new',
    `R${Math.round(sh.rating)}`,
    `×${sh.overrun.toFixed(1)}`,
    sh.medianMin && '~' + Dates.fmtDur(sh.medianMin),
  ]);

function tagLine(node) {
  const tags = Cat.cloud(node),
    more = tags.length - TAGS_SHOWN;
  if (!tags.length) return '';
  const shown = tags
    .slice(0, TAGS_SHOWN)
    .map((x) => esc(x.label))
    .join(' · ');
  return `<span class="tagline">${shown}${more > 0 ? ` +${more}` : ''}</span>`;
}

/** folds: leave room for the arrow, because a category next to it has one. */
const nodeRow = (
  state,
  node,
  path,
  folds,
) => `<div class="node">${folds ? `<span class="tw">${node.children.length ? icon('chevron_right') : ''}</span>` : ''}<span class="tx"><span class="nm">${esc(node.name)}</span>
          <span class="st">${nodeStats(node, Tree.shrunk(state.tree, path))}</span>${tagLine(node)}</span>
          <button type="button" class="icon-btn" data-act="node-menu" data-path="${pathAttr(path)}" aria-label="Edit ${esc(node.name)}">${icon('more_vert')}</button></div>`;

function branch(state, closed, node, path) {
  if (!node.children.length) return '';
  const folds = node.children.some((c) => c.children.length);
  const items = node.children.map((c) => {
    const p = path.concat(c.name),
      row = nodeRow(state, c, p, folds);
    if (!c.children.length) return `<li>${row}</li>`;
    return (
      `<li><details data-node="${c.id}" ${closed.has(c.id) ? '' : 'open'}><summary>${row}</summary>` +
      `${branch(state, closed, c, p)}</details></li>`
    );
  });
  return `<ul class="${folds ? '' : 'flat'}">${items.join('')}</ul>`;
}

/** What each part of a category's line means: [an example, the meaning]. */
const LEGEND = [
  ['8', 'Bets you finished in it, won or lost. “New” means none yet.'],
  ['75%', 'How many of them you won.'],
  ['R1200', 'How hard it is for you. It starts at 1200 and goes up when you lose.'],
  ['×1.3', 'How much longer it takes than you guess. ×1.3 is 30% longer.'],
  ['~' + Dates.fmtDur(25), 'How long it usually takes.'],
];
const TIPS = [
  'A new category borrows its numbers from the one above it.',
  `The small words under a category are how I recognize it. Tap ${icon('more_vert')} to change them.`,
];
/** The sheet behind the question mark. */
export const treeHelp = () =>
  `<div class="dlg-body tree-help"><dl>${LEGEND.map(([part, meaning]) => `<div><dt>${part}</dt><dd>${meaning}</dd></div>`).join('')}</dl>
      ${TIPS.map((tip) => `<p>${tip}</p>`).join('')}</div>`;
const NO_CATEGORIES = `<div class="empty">${spot('account_tree-fill')}No categories yet. Run the setup, or just type a task and I'll suggest some.</div>`;

const settingText = (name, note) =>
  `<span class="tx"><span class="nm">${name}</span><span class="st">${note}</span></span>`;
const setting = (act, name, note, cls = '') =>
  `<button type="button" class="setting ${cls}" data-act="${act}">${settingText(name, note)}</button>`;

/** For the surprise bonus the whole row is the switch; the component in it only shows the state. */
function settings(state) {
  const on = !state.settings.noSurprise;
  return `<h2>Settings</h2>
      <div class="setting-list"><button type="button" class="setting" role="switch" aria-checked="${on}" data-act="surprise">
        ${settingText('Surprise bonus', 'After a win at 50% odds or better, the winnings sometimes count twice (15%) or four times (5%).')}
        <m3e-switch ${on ? 'checked' : ''} inert aria-hidden="true"></m3e-switch></button></div>
      <div class="setting-list">${setting('wizard', 'Setup wizard', 'Choose your categories again')}
        ${setting('export-categories', 'Export categories', 'Copy your categories for Claude')}
        ${setting('export', 'Export', 'Save everything to a file')}
        ${setting('import', 'Import', 'Replace everything with a saved file')}</div>
      <div class="setting-list">${setting('reset', 'Reset', 'Delete your coins, cards, bets and tree', 'danger')}</div>`;
}

/** closed: Set of ids of the categories that are folded. */
export function treeView(state, closed) {
  const { tree } = state,
    version = __VERSION__;
  return `<div class="head-row"><h2>Experience tree</h2>
        <button type="button" class="icon-btn" data-act="tree-help" aria-label="What the numbers mean">${icon('help')}</button></div>
      <div class="node"><span class="tx"><span class="nm">All</span><span class="st">${nodeStats(tree, Tree.shrunk(tree, []))}</span></span>
        <button type="button" class="icon-btn" data-act="add-root" aria-label="Add category">${icon('add')}</button></div>
      <div class="tree">${branch(state, closed, tree, [])}</div>
      ${tree.children.length ? '' : NO_CATEGORIES}
      ${settings(state)}
      ${version ? `<p class="version">Version ${version}</p>` : ''}`;
}
