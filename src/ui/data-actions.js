/* Your data as a whole: export, import, reset, and changes made in another tab. */
import * as Model from '../logic/model.js';
import * as Sparks from '../logic/sparks.js';
import * as Store from '../logic/store.js';
import { refreshCards, setText } from './composer.js';
import { askConfirm } from './dialogs.js';
import { el, toast } from './dom.js';
import { commit, renderAll } from './render.js';
import { closeCountdown } from './spark-actions.js';
import { setState, state } from './state.js';
import { wizard } from './wizard.js';

export function exportData() {
  const blob = new Blob([Store.exportJSON(state)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `dareyou-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const chooseImport = () => el.importFile.click();

async function importData(file) {
  try {
    const next = Store.importJSON(await file.text());
    const summary = `The file has ${next.tasks.length} bets and Elo ${Math.round(next.user.elo)}.`;
    if (!(await askConfirm('Replace your data?', 'Replace', summary))) return;
    setState(next);
    commit();
    toast('Imported.');
  } catch (err) {
    toast('Import failed: ' + err.message);
  }
}

export async function resetData() {
  if (!(await askConfirm('Reset everything?', 'Reset', 'Your Elo, bets and tree will be deleted.'))) return;
  setState(Model.fresh());
  setText('');
  commit();
  wizard();
}

export function watchData() {
  el.importFile.addEventListener('change', () => {
    const file = el.importFile.files[0];
    el.importFile.value = '';
    if (file) importData(file);
  });
  window.addEventListener('storage', (ev) => {
    if (ev.key !== Store.KEY) return;
    setState(Store.load());
    renderAll();
    if (!Sparks.current(state)) closeCountdown(); // started or cancelled in the other tab
    refreshCards();
  });
}
