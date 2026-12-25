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

const nodeRow = (
  state,
  node,
  path,
) => `<div class="node"><span class="tw">${node.children.length ? icon('chevron_right') : ''}</span><span class="tx"><span class="nm">${esc(node.name)}</span>
          <span class="st">${nodeStats(node, Tree.shrunk(state.tree, path))}</span>${tagLine(node)}</span>
          <button type="button" class="icon-btn" data-act="node-menu" data-path="${pathAttr(path)}" aria-label="Edit ${esc(node.name)}">${icon('more_vert')}</button></div>`;

function branch(state, closed, node, path) {
  if (!node.children.length) return '';
  const items = node.children.map((c) => {
    const p = path.concat(c.name),
      row = nodeRow(state, c, p);
    if (!c.children.length) return `<li>${row}</li>`;
    return (
      `<li><details data-node="${c.id}" ${closed.has(c.id) ? '' : 'open'}><summary>${row}</summary>` +
      `${branch(state, closed, c, p)}</details></li>`
    );
  });
  return `<ul>${items.join('')}</ul>`;
}

const LEGEND =
  'bets · win % · difficulty R · overrun × · typical time. New categories borrow from their parent until they have history. ' +
  'Small words are the tags I recognize each one by; edit them in the ⋮ menu.';
const NO_CATEGORIES = `<div class="empty">${spot('account_tree-fill')}No categories yet. Run the setup, or just type a task and I'll suggest some.</div>`;

/** closed: Set of ids of the categories that are folded. */
export function treeView(state, closed) {
  const { tree } = state,
    version = __VERSION__;
  return `<h2>Experience tree</h2>
      <p class="legend">${LEGEND}</p>
      <div class="node"><span class="tx"><span class="nm">All</span><span class="st">${nodeStats(tree, Tree.shrunk(tree, []))}</span></span>
        <button type="button" class="icon-btn" data-act="add-root" aria-label="Add category">${icon('add')}</button></div>
      <div class="tree">${branch(state, closed, tree, [])}</div>
      ${tree.children.length ? '' : NO_CATEGORIES}
      <div class="settings"><m3e-button class="btn" variant="tonal" size="small" data-act="wizard">Setup wizard</m3e-button>
        <m3e-button class="btn outlined" variant="outlined" size="small" data-act="export">Export</m3e-button>
        <m3e-button class="btn outlined" variant="outlined" size="small" data-act="import">Import</m3e-button>
        <m3e-button class="btn text danger" variant="text" size="small" data-act="reset">Reset</m3e-button></div>
      ${version ? `<p class="version">Version ${version}</p>` : ''}`;
}
