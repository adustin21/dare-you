/* Category picker: browse, search, or type a new path of any depth ("studies / df posts / intro"). */
import * as Cat from '../logic/categorizer.js';
import { resolveCategory } from '../logic/parser.js';
import { splitPath } from '../logic/phrase.js';
import * as Tree from '../logic/tree.js';
import { ask, dialog, head } from './dialogs.js';
import { el, isTouch } from './dom.js';
import { esc, field, pathAttr, pathHTML, readPath } from './html.js';
import { icon } from './icons.js';
import { state } from './state.js';

const pickRow = (path, html) =>
  `<div class="prow"><button type="button" class="pick" data-act="pick" data-path="${pathAttr(path)}">${html}</button></div>`;

/** Paths the typed text could create, nearest existing parent first. */
function creatable(query, level) {
  const segs = splitPath(query);
  if (!segs.length) return [];
  const paths = [level.concat(segs)];
  if (!level.length && segs.length > 1) paths.unshift(resolveCategory(segs, state.tree).path || segs);
  const seen = new Set();
  return paths
    .map((p) => Tree.canonical(state.tree, p))
    .filter((p) => {
      const key = Tree.key(p);
      if (Tree.find(state.tree, p) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function searchResults(query, level) {
  const found = Cat.matchPaths(state.tree, query).map((p) => pickRow(p, esc(Tree.label(p))));
  const create = creatable(query, level).map((p) => pickRow(p, pathHTML(p, Tree.chain(state.tree, p).length - 1)));
  return (/[/>›]/.test(query) ? create.concat(found) : found.concat(create)).join(''); // a typed path means "make this"
}

function childRow(node, level) {
  const path = pathAttr(level.concat(node.name)),
    inside = node.children.length;
  return (
    `<div class="prow"><button type="button" class="pick" data-act="pick" data-path="${path}">${esc(node.name)} <small>${node.n ? node.n + ' bets' : ''}</small></button>
              <button type="button" class="drill" data-act="drill" data-path="${path}" data-empty="${inside ? '' : '1'}"` +
    ` aria-label="${inside ? 'Open' : 'Add inside'} ${esc(node.name)}">${icon(inside ? 'chevron_right' : 'add')}</button></div>`
  );
}

/** The categories inside `level`, with the way back up. */
function browse(level, suggestion) {
  const node = Tree.find(state.tree, level) || state.tree;
  const here = level.length ? level[level.length - 1] : null;
  const crumb = (label, n) =>
    `<m3e-button class="btn text" variant="text" size="small" data-act="crumb" data-n="${n}">${label}</m3e-button>`;
  const crumbs = [crumb('All', 0)].concat(level.map((s, i) => icon('chevron_right') + crumb(esc(s), i + 1))).join(' ');
  const edit =
    suggestion && !here
      ? `<div class="prow"><button type="button" class="pick" data-act="edit">Edit “${esc(suggestion.join(' / '))}”</button></div>`
      : '';
  return (
    edit +
    `<div class="crumbs">${crumbs}</div>` +
    (here ? pickRow(level, `Use <b>${esc(here)}</b>`) : '') +
    node.children.map((c) => childRow(c, level)).join('') +
    `<div class="muted hint">Type above to add ${here ? 'inside ' + esc(here) : 'a new one'}. Use / for deeper levels.</div>`
  );
}

/** suggestion: path offered as an editable starting point. Resolves to a path or null. */
export function pickCategory(title, suggestion) {
  let level = [],
    query = '';
  const input = () => el.dlg.querySelector('#cat-q');
  const body = () => el.dlg.querySelector('.dlg-body');
  const render = () => {
    body().innerHTML = query.trim() ? searchResults(query, level) : browse(level, suggestion);
    input().placeholder = level.length ? `Inside ${level[level.length - 1]}` : 'Category / Subcategory';
  };
  const setQuery = (v) => {
    query = v;
    input().value = v;
    render();
  };

  return ask((finish) => {
    const actions = {
      pick: (b) => finish(readPath(b.dataset.path)),
      drill: (b) => {
        level = readPath(b.dataset.path);
        setQuery('');
        if (b.dataset.empty) input().focus();
      },
      crumb: (b) => {
        level = level.slice(0, +b.dataset.n);
        setQuery('');
      },
      edit: () => {
        setQuery(suggestion.join(' / '));
        input().focus();
      },
      submit: () => {
        const first = query.trim() && body().querySelector('[data-act=pick]'); // Enter takes the first row shown
        if (first) finish(readPath(first.dataset.path));
      },
    };
    const search = field('Find or create', 'id="cat-q" autocapitalize="off" enterkeyhint="done"', '', ' ');
    dialog(head(title || 'Choose category') + `<form>${search}</form><div class="dlg-body"></div>`, {
      onAct: (act, b) => actions[act](b),
      onInput: (ev) => {
        if (ev.target.id !== 'cat-q') return;
        query = ev.target.value;
        render();
      },
      onDismiss: () => finish(null),
    });
    render();
    if (!isTouch()) setTimeout(() => input() && input().focus(), 30);
  });
}
