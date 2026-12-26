/* The ⋮ menu of a category: its words, and adding, renaming, moving, merging and deleting. */
import * as Cat from '../logic/categorizer.js';
import { byComma, splitPath } from '../logic/phrase.js';
import * as Tree from '../logic/tree.js';
import { pickCategory } from './category-picker.js';
import { draftsFollow, reanalyze } from './composer.js';
import { ask, askConfirm, askText, dialog, head } from './dialogs.js';
import { toast } from './dom.js';
import { esc, field } from './html.js';
import { icon } from './icons.js';
import { commit } from './render.js';
import { state, ui } from './state.js';
import { treeHelp } from './view-tree.js';

const ACTIONS = [
  ['add', 'Add subcategory'],
  ['rename', 'Rename'],
  ['move', 'Move under…'],
  ['merge', 'Merge into…'],
  ['delete', 'Delete'],
];

// ---------- the sheet ----------
function wordCloud(node) {
  const tags = Cat.cloud(node),
    max = Math.max(1, ...tags.map((x) => x.n));
  if (!tags.length) return '<small>None yet. I learn them from your bets.</small>';
  return tags
    .map(
      (
        x,
      ) => `<button type="button" class="chip" data-act="untag" data-t="${esc(x.t)}" aria-label="Forget ${esc(x.label)}"
              style="font-size:${(13 + (6 * x.n) / max).toFixed(1)}px">${esc(x.label)}${icon('close')}</button>`,
    )
    .join('');
}

function sheetHTML(path, node) {
  const actions = ACTIONS.map(
    ([v, label]) => `<button type="button" class="chip" data-act="do" data-v="${v}">${label}</button>`,
  );
  return (
    head(Tree.label(path)) +
    `<div class="muted">Words that point here. Tap one to forget it.</div>
          <div class="dlg-body"><div class="cloud">${wordCloud(node)}</div>
          <form class="inline">${field('Add words', 'name="v" enterkeyhint="done"', '', 'Short name, Nickname')}<m3e-button class="btn" variant="tonal" size="small" type="submit">Add</m3e-button></form>
          <div class="grid-chips">${actions.join('')}</div></div>`
  );
}

/** Category sheet: its tag cloud plus the structural actions. Resolves to the chosen action. */
function nodeSheet(path) {
  const node = Tree.find(state.tree, path);
  return ask((finish) => {
    const show = () =>
      dialog(sheetHTML(path, node), {
        onAct: (act, b) => {
          if (act === 'do') return finish(b.dataset.v);
          if (act === 'untag') Cat.removeTag(state, path, b.dataset.t);
          else if (act === 'submit') Cat.addTags(state, path, byComma(b.v.value));
          commit();
          show();
        },
        onDismiss: () => {
          finish(null);
          if (ui.analysis) reanalyze();
        },
      });
    show();
  });
}

// ---------- actions ----------
/** names: "A, B / C". Says so when there was nothing new to add. */
function addCategories(names, parent) {
  const paths = byComma(names)
    .map(splitPath)
    .filter((p) => p.length)
    .map((p) => parent.concat(p));
  if (!paths.length) return toast('Use at least one letter or number in the name.');
  const fresh = paths.filter((p) => !Tree.find(state.tree, p));
  fresh.forEach((p) => Tree.ensurePath(state.tree, p));
  if (fresh.length) return;
  toast(
    paths.length === 1
      ? `Already there: ${Tree.label(Tree.canonical(state.tree, paths[0]))}.`
      : 'Those are already there.',
  );
}

/** Two categories with the same name in one place become one, so ask first. */
async function okToMerge(from, to) {
  const other = Tree.clash(state, from, to);
  return (
    !other ||
    askConfirm(
      `Merge into “${other.name}”?`,
      'Merge',
      `There is already a “${other.name}” there. Bets, tags and subcategories will be combined.`,
    )
  );
}

/** Resolving to false skips the save. A cancelled add or delete still saves, which changes nothing. */
const nodeActions = {
  async add(path, name) {
    const names = await askText(`Add inside ${name}`, '', 'Topic, Topic / Subtopic');
    if (names) addCategories(names, path);
  },
  async rename(path, name) {
    const typed = await askText('Rename', name);
    if (!typed || typed === name) return false;
    const to = path.slice(0, -1).concat(Tree.checkName(typed));
    if (!(await okToMerge(path, to))) return false;
    Tree.rename(state, path, typed);
    draftsFollow(path, to);
  },
  async move(path, name) {
    const target = await pickCategory(`Move ${name} under…`);
    if (!target) return false;
    const to = Tree.canonical(state.tree, target).concat(name);
    if (!(await okToMerge(path, to))) return false;
    Tree.relocate(state, path, to);
    draftsFollow(path, to);
  },
  async merge(path, name) {
    const target = await pickCategory(`Merge ${name} into…`);
    if (!target || Tree.key(target) === Tree.key(path)) return false;
    const to = Tree.canonical(state.tree, target);
    Tree.relocate(state, path, to);
    draftsFollow(path, to);
  },
  async delete(path, name) {
    if (!(await askConfirm(`Delete ${name}?`, 'Delete', 'Subcategories move up, its bets fall back to the parent.')))
      return;
    Tree.remove(state, path);
    draftsFollow(path, path.slice(0, -1));
  },
};

export async function openCategory(path) {
  const act = await nodeSheet(path);
  if (!act) return;
  try {
    if ((await nodeActions[act](path, path[path.length - 1])) === false) return;
    commit();
    if (ui.analysis) reanalyze();
  } catch (err) {
    toast(err.message);
  }
}

export const openTreeHelp = () => dialog(head('What the numbers mean') + treeHelp(), {});

export async function addRootCategory() {
  const names = await askText('New category', '', 'Category, Category / Subcategory');
  if (names) addCategories(names, []);
  commit();
}
