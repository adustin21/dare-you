/* Persistence: one localStorage key with a version. Older versions are not read: see "TEMPORARY" in CLAUDE.md. */
import * as Model from './model.js';

/** Every data version has its own key, so older data stays where it is, untouched. */
export const KEY = 'dareyou.v5';
const VERSION = Model.fresh().version;

const known = (s) => !!s && s.version === VERSION;

export function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (known(s)) return s;
  } catch (e) {
    console.warn('load failed', e);
  }
  return Model.fresh();
}

export function save(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch (e) {
    console.warn('save failed', e);
  }
}

export function exportJSON(s) {
  return JSON.stringify(s, null, 2);
}

export function importJSON(str) {
  const s = JSON.parse(str);
  if (!s || !s.tree || !Array.isArray(s.tasks)) throw new Error('Not a Dare You export');
  if (!known(s)) throw new Error('This file is from another version of the app');
  return s;
}
