/* The one copy of the saved state, and what the page itself remembers. */
import * as Store from '../logic/store.js';

/** Importers always see the current value. Replace it only through setState. */
export let state = Store.load();
export function setState(next) { state = next; }
export function save() { Store.save(state); }

/** Not saved. Maps are keyed by draft index. */
export const ui = {
  text: '',             // what is typed in the composer
  analysis: null,       // what was understood in it
  eff: [],              // the drafts with your choices applied
  seq: 0,               // number of the latest analysis; older ones are dropped
  ignored: new Set(),   // tokens to treat as plain text
  splits: {},           // position in the text -> split here or not
  ov: {},               // choices per draft: path, estimateMin, deadline, sessionMin, steps
  estOpen: {}, dlOpen: {}, why: {},                       // open panels per draft
  tab: 'bets',
  closed: new Set(),    // folded categories
  openStep: null,       // step whose actions are shown
  openDone: new Set(),  // parents whose finished steps are shown
};
