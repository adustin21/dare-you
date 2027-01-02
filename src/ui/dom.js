/* The fixed elements of index.html, and the toast. */
export const $ = (s) => document.querySelector(s);
export const $$ = (s) => [...document.querySelectorAll(s)];

export const el = {
  coin: $('#coin'),
  coins: $('#coins'),
  locked: $('#locked'),
  pill: $('#session-pill'),
  main: $('#main'),
  side: $('#side-tree'),
  views: {
    bets: $('#view-bets'),
    sparks: $('#view-sparks'),
    cards: $('#view-cards'),
    history: $('#view-history'),
    tree: $('#view-tree'),
  },
  dock: $('#dock'),
  sheet: $('#sheet'),
  input: $('#input'),
  backdrop: $('#backdrop'),
  clear: $('#clear'),
  paste: $('#paste'),
  dlg: $('#dlg'),
  toast: $('#toast'),
  update: $('#update'),
  importFile: $('#import-file'),
};

/** Touch screens: no automatic focus, and Enter is a new line. */
export const isTouch = () => matchMedia('(pointer: coarse)').matches;

let toastTimer;
export function toast(msg, ms) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms || 2600);
}
